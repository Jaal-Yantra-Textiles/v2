/**
 * #3062 slice 4 — PRODUCTION OVER THE LINK, through the real routes, in one
 * process that plays both sides:
 *
 *   - the dedicated INSTANCE (sila.you's shape): it signs real link tokens and
 *     calls this server's `/link/production/*` over HTTP (`JYT_LINK_URL`
 *     points back at the test server);
 *   - JYT: the makers, their runs, the bill, the house ledger, PayU's answer.
 *
 * The Marlo shape: a design, an estimate request to two makers, maker A
 * prices ₹800 × 6, the instance accepts over the link, pays (house ledger, or
 * PayU), the maker makes it, the instance passes the check, points the pieces
 * at its own warehouse, the maker ships, the instance receives.
 *
 * And the refusals: no token → 401; another instance cannot touch these jobs;
 * a token whose `sub` claims this partner but was signed by another instance
 * is refused; a body swapped under a signed token → 401; a repeated write
 * returns the first answer and writes nothing twice.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/production-over-link-scenario.spec.ts
 */
import { generateKeyPairSync, randomUUID } from "node:crypto"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { __resetLinkJtis, linkRequest, signLinkToken } from "../../src/lib/jyt-link"
import { HOUSE_WAIVER_BY, houseChargeRef } from "../../src/lib/jyt-link-production"
import { GONE_AFTER_MISSES, PRODUCTION_EVENTS, syncProductionJobs } from "../../src/lib/jyt-production-link"
import { installStoreEmailTemplates } from "../../src/lib/store-email-templates/install"
import { JYT_NETWORK_MODULE } from "../../src/modules/jyt_network"
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"

jest.setTimeout(300 * 1000)

const ENV_KEYS = [
  "JYT_INSTANCE_PROFILE",
  "JYT_DEDICATED_INSTANCES",
  "JYT_LINK_PRIVATE_KEY",
  "JYT_INSTANCE_AUDIENCE",
  "JYT_LINK_PARTNER_ID",
  "JYT_LINK_URL",
] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
const PASSWORD = "supersecret"

type Keys = { privateKey: string; publicKey: string }
const keyPair = (): Keys => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
  return {
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
  }
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("a dedicated instance runs production on JYT over the link (#3062 slice 4)", () => {
    const SILA_KEYS = keyPair()
    const OTHER_KEYS = keyPair()
    const SILA_AUD = "sila-instance.test"
    const OTHER_AUD = "other-instance.test"
    let jytUrl: string

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const fail = (p: Promise<any>) => p.catch((e) => e.response)
    /** A link call as the instance: `{status, data}` either way. */
    const link = async (path: string, body?: unknown, method?: "GET" | "POST") => {
      try {
        const data = await linkRequest(path, { body, method })
        return { status: 200, data }
      } catch (e: any) {
        return { status: e.status as number, data: e.body }
      }
    }

    const login = async (tag: string) => {
      const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const email = `plink-${unique}@jyt.test`
      await api.post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      const res = await api.post(
        "/partners",
        { name: `Partner ${unique}`, handle: `plink-${unique}`, admin: { email, first_name: "P", last_name: tag } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = res.data.partner.id as string
      await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
      const l2 = await api.post("/auth/partner/emailpass", { email, password: PASSWORD })
      return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }
    const warehouse = async (partnerId: string, name: string) => {
      const loc = await (getContainer().resolve(Modules.STOCK_LOCATION) as any).createStockLocations({
        name: `${name} ${partnerId.slice(-6)}`,
      })
      const l: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await l.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } }])
      return loc.id as string
    }
    const producerPlan = async (partnerId: string) => {
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({
        name: `Producer ${partnerId}`,
        slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
        price: 2000,
        currency_code: "inr",
        features: { producer: true },
      })
      await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
    }
    const rateCard = (partnerId: string) =>
      createCapabilityRateWorkflow(getContainer()).run({
        input: {
          partner_id: partnerId,
          technique: "stitching",
          unit: "piece",
          price_low: 800,
          price_high: 1000,
          setup_fee: 0,
          lead_days: 10,
          source: "partner_quoted",
          status: "confirmed",
        } as any,
      })

    /** The process now speaks as this instance. */
    const asInstance = (who: { id: string }, keys: Keys, audience: string) => {
      process.env.JYT_LINK_PRIVATE_KEY = keys.privateKey
      process.env.JYT_INSTANCE_AUDIENCE = audience
      process.env.JYT_LINK_PARTNER_ID = who.id
    }

    type World = Awaited<ReturnType<typeof world>>
    const world = async () => {
      const container = getContainer()
      await ensureHouseStoreRegion(container)
      const sila = await login("sila")
      const other = await login("other")
      const makerA = await login("maker-a")
      const makerB = await login("maker-b")
      await producerPlan(sila.id)
      await producerPlan(other.id)
      await rateCard(makerA.id)
      await rateCard(makerB.id)
      const silaHome = await warehouse(sila.id, "Sila home")
      const otherHome = await warehouse(other.id, "Other home")
      await warehouse(makerA.id, "Maker A")
      await warehouse(makerB.id, "Maker B")
      // JYT's registry: two instances, each with its own key and partner.
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { partner_id: sila.id, audience: SILA_AUD, api_url: `https://${SILA_AUD}`, instance_public_key: SILA_KEYS.publicKey },
        { partner_id: other.id, audience: OTHER_AUD, api_url: `https://${OTHER_AUD}`, instance_public_key: OTHER_KEYS.publicKey },
      ])
      asInstance(sila, SILA_KEYS, SILA_AUD)
      return { container, sila, other, makerA, makerB, silaHome, otherHome }
    }

    const statusOf = async (referenceId: string) => {
      const r = await link("/link/production/status")
      expect(r.status).toBe(200)
      return (r.data.jobs as any[]).find((j) => j.reference_id === referenceId)
    }
    const until = async (referenceId: string, state: string) => {
      let job: any
      for (let i = 0; i < 40; i++) {
        job = await statusOf(referenceId)
        if (job?.state === state) return job
        await sleep(250)
      }
      return job
    }

    /** Design → request to A and B → A prices ₹800 × 6, B says no → accepted over the link. */
    const upToAccepted = async (w: World, tag: string, acceptBody: Record<string, unknown> = {}) => {
      const d = await link("/link/production/designs", {
        reference_id: `design-${tag}`,
        name: "Marlo top",
        description: "silk top, 6 pieces",
        design_type: "Original",
        priority: "High",
      })
      expect(d.status).toBe(200)
      expect(d.data.replayed).toBe(false)
      const designId = d.data.design.id as string
      expect(d.data.design.owner_partner_id).toBe(w.sila.id)

      const sent = await link("/link/production/estimate-requests", {
        reference_id: `request-${tag}`,
        design_id: designId,
        maker_ids: [w.makerA.id, w.makerB.id],
        facets: { technique: "stitching", quantity: 6 },
      })
      expect(sent.status).toBe(200)
      const request = sent.data.estimate_request
      expect(request.estimates).toHaveLength(2)
      expect((await statusOf(`request-${tag}`)).state).toBe("asking_makers")

      const a = await fail(api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, w.makerA.headers))
      expect(a.status).toBe(200)
      await fail(api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "cannot_make" }, w.makerB.headers))
      expect((await statusOf(`request-${tag}`)).state).toBe("estimates_in")

      const listed = await link(`/link/production/designs/${designId}/estimate-requests`)
      const est = (listed.data.estimate_requests[0].estimates as any[]).find((e) => e.maker.id === w.makerA.id)
      expect(est).toMatchObject({ unit_price: 800, quantity: 6, total: 4800 })

      const took = await link(`/link/production/estimate-requests/${request.id}/accept`, { response_id: est.response_id, ...acceptBody })
      expect(took.status).toBe(200)
      expect(took.data.replayed).toBe(false)
      expect(Number(took.data.bill.total)).toBe(4800)
      return { designId, request, responseId: est.response_id as string, billId: took.data.bill.id as string, jobId: took.data.job_id as string }
    }

    const makeIt = async (w: World, runId: string) => {
      for (const step of ["accept", "start", "finish"]) {
        expect((await fail(api.post(`/partners/production-runs/${runId}/${step}`, {}, w.makerA.headers))).status).toBe(200)
      }
      expect((await fail(api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 6 }, w.makerA.headers))).status).toBe(200)
    }

    beforeAll(() => {
      jytUrl = String((api as any).defaults?.baseURL || "").replace(/\/+$/, "")
      expect(jytUrl).toMatch(/^http/)
      delete process.env.JYT_INSTANCE_PROFILE
      process.env.JYT_LINK_URL = jytUrl
      __resetLinkJtis()
    })
    afterAll(() => {
      for (const k of ENV_KEYS) {
        if (SAVED[k] === undefined) delete process.env[k]
        else process.env[k] = SAVED[k]
      }
    })

    it("house store: design → estimates → accept → charged to the house ledger once → made → checked → sent home → received", async () => {
      const w = await world()
      const link_: any = w.container.resolve(JYT_LINK_MODULE)
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)
      const inquiries: any = w.container.resolve(DESIGN_INQUIRY_MODULE)
      await link_.createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })

      // ── No token, no entry.
      expect((await fail(api.get("/link/production/status"))).status).toBe(401)

      const { designId, request, responseId, billId, jobId } = await upToAccepted(w, "house")

      // ── Replays write nothing twice.
      const d2 = await link("/link/production/designs", { reference_id: "design-house", name: "Marlo top", description: "silk top, 6 pieces", design_type: "Original", priority: "High" })
      expect(d2.data).toMatchObject({ replayed: true, design: { id: designId } })
      const r2 = await link("/link/production/estimate-requests", {
        reference_id: "request-house",
        design_id: designId,
        maker_ids: [w.makerA.id, w.makerB.id],
        facets: { technique: "stitching", quantity: 6 },
      })
      expect(r2.data).toMatchObject({ replayed: true, estimate_request: { id: request.id } })
      expect(await inquiries.listDesignInquiries({ design_id: designId, kind: "estimate" })).toHaveLength(1)
      const a2 = await link(`/link/production/estimate-requests/${request.id}/accept`, { response_id: responseId })
      expect(a2.data).toMatchObject({ replayed: true, bill: { id: billId } })
      expect(await bills.listPurchaseBills({ buyer_partner_id: w.sila.id })).toHaveLength(1)
      expect((await statusOf("request-house")).state).toBe("awaiting_payment")

      // ── House: no PayU, no deposit wait. The whole bill is waived on JYT and
      // charged once to the house ledger; the maker gets the job now.
      const paid = await link(`/link/production/bills/${billId}/pay`, {})
      expect(paid.status).toBe(200)
      expect(paid.data).toMatchObject({ paid_by: "house_ledger", house: { waived: true, charged_now: 4800, charged_total: 4800 } })
      const again = await link(`/link/production/bills/${billId}/pay`, {})
      expect(again.data).toMatchObject({ paid_by: "house_ledger", house: { waived: false, charged_now: 0, charged_total: 4800 } })

      const entries = await link_.listLinkDepositEntries({ partner_id: w.sila.id })
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({ kind: "charge", source_ref: houseChargeRef(billId) })
      expect(Number(entries[0].amount)).toBe(-4800)
      const payments = await bills.listPurchaseBillPayments({ bill_id: billId })
      const waived = payments.filter((p: any) => p.status === "waived")
      expect(waived).toHaveLength(1)
      expect(waived[0]).toMatchObject({ waived_by: HOUSE_WAIVER_BY })
      expect(Number(waived[0].amount)).toBe(4800)
      expect(payments.filter((p: any) => p.status === "pending")).toHaveLength(0)

      const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
      expect(job.id).toBe(jobId)
      expect(job.status).toBe("sent")
      const runId = job.production_run_id as string
      expect(runId).toBeTruthy()
      const withMaker = await until("request-house", "with_maker")
      expect(withMaker).toMatchObject({ state: "with_maker", job_id: jobId, bill_id: billId, maker: { id: w.makerA.id }, maker_run: { id: runId } })

      // ── The maker makes it; the instance's sync sees "awaiting check".
      await makeIt(w, runId)
      expect((await until("request-house", "awaiting_check")).state).toBe("awaiting_check")

      // ── The check, over the link, once.
      const qc = await link(`/link/production/jobs/${jobId}/quality-check`, { reference_id: "qc-house-1", result: "passed" })
      expect(qc.status).toBe(200)
      expect(qc.data).toMatchObject({ replayed: false, check: { outcome: "passed" } })
      const qc2 = await link(`/link/production/jobs/${jobId}/quality-check`, { reference_id: "qc-house-1", result: "passed" })
      expect(qc2.data).toMatchObject({ replayed: true, check: { check_id: qc.data.check.check_id } })
      expect((await bills.retrievePurchaseBillJob(jobId)).quality_checked_at).toBeTruthy()
      expect((await statusOf("request-house")).state).toBe("checked")

      // ── Where the pieces go: only the instance partner's own warehouse.
      expect((await link(`/link/production/runs/${runId}/send-to`, { location_id: w.otherHome })).status).toBe(400)
      const set = await link(`/link/production/runs/${runId}/send-to`, { location_id: w.silaHome })
      expect(set.data).toMatchObject({ send_to_kind: "location", send_to_location_id: w.silaHome, changed: true })
      expect((await link(`/link/production/runs/${runId}/send-to`)).data.your_location_ids).toContain(w.silaHome)

      // ── The maker ships them; the instance sees "shipped".
      const sent = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 6, reason: "stock" }, w.makerA.headers))
      expect(sent.status).toBe(200)
      const transferId = sent.data.goods_transfer.transfer_id as string
      expect((await statusOf("request-house")).state).toBe("shipped")
      const listed = await link(`/link/production/runs/${runId}/transfers`)
      expect(listed.data.transfers.map((t: any) => t.id)).toContain(transferId)

      // ── Received, once.
      const rec = await link(`/link/production/runs/${runId}/transfers/${transferId}/receive`, { received_quantity: 6 })
      expect(rec.status).toBe(200)
      expect(rec.data.receipt).toMatchObject({ already_received: false, received_quantity: 6 })
      const rec2 = await link(`/link/production/runs/${runId}/transfers/${transferId}/receive`, { received_quantity: 6 })
      expect(rec2.data.receipt).toMatchObject({ already_received: true, moved: false })
      expect((await statusOf("request-house")).state).toBe("received")
      const fulfilled: any = w.container.resolve("fullfilled_orders")
      expect(await fulfilled.retrieveGoodsTransfer(transferId)).toMatchObject({ status: "delivered" })

      // Nothing more on the ledger after all that.
      expect(await link_.listLinkDepositEntries({ partner_id: w.sila.id })).toHaveLength(1)

      // ── Another instance: its own token reaches none of sila's jobs.
      asInstance(w.other, OTHER_KEYS, OTHER_AUD)
      expect((await link("/link/production/status")).data.jobs).toEqual([])
      expect((await link(`/link/production/designs/${designId}/estimate-requests`)).status).toBe(404)
      expect((await link(`/link/production/estimate-requests/${request.id}/accept`, { response_id: responseId })).status).toBe(404)
      expect((await link(`/link/production/bills/${billId}/pay`, {})).status).toBe(404)
      expect((await link(`/link/production/jobs/${jobId}/quality-check`, { reference_id: "qc-other", result: "failed", notes: "x" })).status).toBe(404)
      expect((await link(`/link/production/runs/${runId}/send-to`)).status).toBe(404)
      expect((await link(`/link/production/runs/${runId}/send-to`, { location_id: w.otherHome })).status).toBe(404)
      expect((await link(`/link/production/runs/${runId}/transfers/${transferId}/receive`, {})).status).toBe(404)
      expect(
        (await link("/link/production/estimate-requests", { reference_id: "steal", design_id: designId, maker_ids: [w.makerA.id], facets: { technique: "stitching", quantity: 1 } })).status
      ).toBe(404)

      // ── The other instance's key, claiming to speak for sila: refused. The
      // partner is the registry entry's, never the token's word for it.
      const forged = jwt.sign({}, OTHER_KEYS.privateKey, {
        algorithm: "ES256",
        issuer: OTHER_AUD,
        audience: "jyt-link",
        subject: w.sila.id,
        jwtid: randomUUID(),
        expiresIn: 60,
      })
      const forgedRes = await fetch(`${jytUrl}/link/production/status`, { headers: { authorization: `Bearer ${forged}` } })
      const forgedBody: any = await forgedRes.json().catch(() => null)
      expect(forgedBody?.jobs ?? []).toEqual([])
      expect(forgedRes.status).toBe(401)

      // ── A body swapped under a signed token.
      asInstance(w.sila, SILA_KEYS, SILA_AUD)
      const token = signLinkToken({ reference_id: "qc-house-2", result: "passed" }, { method: "POST", path: `/link/production/jobs/${jobId}/quality-check` })
      const swapped = await fetch(`${jytUrl}/link/production/jobs/${jobId}/quality-check`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ reference_id: "qc-house-2", result: "failed", notes: "swapped" }),
      })
      expect(swapped.status).toBe(401)
    })

    it("a paying store: the bill's PayU link through JYT, settled only by PayU's own record for that bill", async () => {
      const w = await world()
      const link_: any = w.container.resolve(JYT_LINK_MODULE)
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)

      const { billId, jobId } = await upToAccepted(w, "payu", { payment_mode: "deposit", deposit_pct: 50 })
      const paid = await link(`/link/production/bills/${billId}/pay`, {})
      expect(paid.status).toBe(200)
      expect(paid.data.paid_by).toBe("payu")
      // Paying again never makes a second bill, and leaves one open payment.
      await link(`/link/production/bills/${billId}/pay`, {})
      expect(await bills.listPurchaseBills({ buyer_partner_id: w.sila.id })).toHaveLength(1)
      const open = await bills.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
      expect(open).toHaveLength(1)
      expect(Number(open[0].amount)).toBe(2400)
      expect((await statusOf("request-payu")).state).toBe("awaiting_payment")

      // PayU's record names ANOTHER bill payment (udf1): nothing settles (#3108).
      const wrong = await processPayuLinkWebhook(
        w.container,
        { status: "success", udf1: `pbill:${open[0].id}`, txnid: `T-wrong-${open[0].id}` },
        { verifyTransaction: (async () => ({ paid: true, status: "success", amount: null, raw: { udf1: "pbill:someone-else" } })) as any }
      ).catch((e: any) => ({ error: e?.message }))
      expect((wrong as any)?.completed ?? false).toBe(false)
      expect((await bills.listPurchaseBillJobs({ bill_id: billId }))[0].status).toBe("awaiting_payment")

      // PayU's own record for this payment: the deposit is in, the maker has the job.
      const right = await processPayuLinkWebhook(
        w.container,
        { status: "success", udf1: `pbill:${open[0].id}`, txnid: `T-${open[0].id}` },
        { verifyTransaction: (async () => ({ paid: true, status: "success", amount: null, raw: { udf1: `pbill:${open[0].id}` } })) as any }
      )
      expect((right as any).completed).toBe(true)
      const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
      expect(job).toMatchObject({ id: jobId, status: "sent" })
      expect(job.production_run_id).toBeTruthy()
      expect((await until("request-payu", "with_maker")).state).toBe("with_maker")

      // A paying store's money never touches a ledger.
      expect(await link_.listLinkDepositEntries({ partner_id: w.sila.id })).toHaveLength(0)
    })

    it("the store's sync: a step backwards is ignored, two syncs at once fire once, cancelled and gone jobs leave the mirror's open list", async () => {
      const w = await world()
      const c = w.container
      const network: any = c.resolve(JYT_NETWORK_MODULE)
      const job = (ref: string, state: string, extra: Record<string, any> = {}) => ({
        reference_id: ref,
        design_id: `d-${ref}`,
        request_id: `inq-${ref}`,
        state,
        request: { id: `inq-${ref}` },
        ...extra,
      })
      const fired: string[] = []
      const syncWith = (jobs: any[], delay = 0) =>
        syncProductionJobs(c, {
          fetchStatus: async () => {
            if (delay) await sleep(delay)
            return { jobs }
          },
          emit: async (list) => {
            fired.push(...list.map((e) => `${e.data.reference_id}:${e.name}:${e.data.to}`))
          },
        })
      const state = async (ref: string) => (await network.listNetworkProductionJobs({ reference_id: ref }))[0]

      expect((await syncWith([job("s-a", "shipped"), job("s-b", "with_maker"), job("s-c", "with_maker")])).changed).toHaveLength(3)
      fired.length = 0

      // A stale read says the shipped job is back with the maker: recorded, not applied, nothing refired.
      const back = await syncWith([job("s-a", "with_maker"), job("s-b", "with_maker"), job("s-c", "with_maker")])
      expect(back.changed).toEqual([])
      expect(back.ignored).toEqual([{ reference_id: "s-a", from: "shipped", to: "with_maker" }])
      expect((await state("s-a")).state).toBe("shipped")
      expect((await state("s-a")).metadata.ignored_regression).toMatchObject({ from: "shipped", to: "with_maker" })
      expect(fired).toEqual([])

      // Two syncs at the same moment see the same change: it fires once.
      const next = [job("s-a", "received"), job("s-b", "awaiting_check"), job("s-c", "with_maker")]
      const both = await Promise.all([syncWith(next, 200), syncWith(next, 0)])
      expect(both.flatMap((r: any) => r.changed).map((x: any) => x.reference_id).sort()).toEqual(["s-a", "s-b"])
      expect(fired.filter((f) => f === "s-b:production.quality_check_due:awaiting_check")).toHaveLength(1)
      expect(fired.filter((f) => f.startsWith("s-a:") && f.includes("status_changed"))).toHaveLength(1)
      fired.length = 0

      // JYT cancelled s-b; s-c no longer comes back at all; s-a's request was deleted there.
      // A cancel applies at once; a job JYT does not show is gone only after GONE_AFTER_MISSES answers in a row.
      const endAnswer = [job("s-a", "received", { request: null }), job("s-b", "cancelled")]
      const first = await syncWith(endAnswer)
      expect(first.changed.map((x: any) => [x.reference_id, x.to])).toEqual([["s-b", "cancelled"]])
      expect((await state("s-a")).state).toBe("received")
      expect((await state("s-c")).state).toBe("with_maker")
      const end = { changed: [] as any[] }
      for (let i = 1; i < GONE_AFTER_MISSES; i++) end.changed.push(...(await syncWith(endAnswer)).changed)
      expect([...first.changed, ...end.changed].map((x: any) => [x.reference_id, x.to]).sort()).toEqual([
        ["s-a", "gone_on_jyt"],
        ["s-b", "cancelled"],
        ["s-c", "gone_on_jyt"],
      ])
      expect((await state("s-c")).state).toBe("gone_on_jyt")
      // Gone and cancelled stay put: nothing moves, nothing fires again.
      fired.length = 0
      expect((await syncWith([])).changed).toEqual([])
      expect(fired).toEqual([])
    })

    it("the store's own side: /partners/production forwards over the link, the mirror follows each step, events fire once, the buyer hears 'in production' once", async () => {
      const w = await world()
      const c = w.container
      const network: any = c.resolve(JYT_NETWORK_MODULE)
      await (c.resolve(JYT_LINK_MODULE) as any).createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      // The store's own emails, as its 10-minute job installs them.
      process.env.JYT_INSTANCE_PROFILE = "store"
      await installStoreEmailTemplates(c)
      delete process.env.JYT_INSTANCE_PROFILE
      const buyer = `marlo-${Date.now().toString(36)}@buyer.test`
      const order = await (c.resolve(Modules.ORDER) as any).createOrders({
        email: buyer,
        currency_code: "inr",
        items: [{ title: "Marlo top", quantity: 6, unit_price: 4000 }],
        shipping_address: { first_name: "Marlo", last_name: "B", address_1: "1 Lake Rd", city: "Goa", postal_code: "403001", country_code: "in" },
      })

      const mine = (path: string, body?: any) =>
        fail(body === undefined ? api.get(path, w.sila.headers) : api.post(path, body, w.sila.headers))
      // Only the store's own partner; a maker logged in here gets nothing.
      expect((await fail(api.get("/partners/production", w.makerA.headers))).status).toBe(404)
      expect((await fail(api.get("/partners/production"))).status).toBe(401)

      const events: string[] = []
      const sync = () =>
        syncProductionJobs(c, {
          emit: async (list) => {
            events.push(...list.map((e) => e.name))
            await (c.resolve(Modules.EVENT_BUS) as any).emit(list)
          },
        })
      const mirror = async () => (await network.listNetworkProductionJobs({ reference_id: "store-req-1" }))[0]
      /** Some steps land a moment later (the QC task comes from a subscriber): sync until one changes. */
      const syncUntilChange = async () => {
        let r: any
        for (let i = 0; i < 40; i++) {
          r = await sync()
          if (r.changed.length) return r
          await sleep(250)
        }
        return r
      }

      const makers = await mine("/partners/production/makers?technique=stitching&quantity=6")
      expect(makers.status).toBe(200)
      expect(makers.data.makers.map((m: any) => m.partner.id)).toEqual(expect.arrayContaining([w.makerA.id]))

      const d = await mine("/partners/production/designs", { reference_id: "store-design-1", name: "Marlo top", description: "x", design_type: "Original", priority: "High" })
      expect(d.status).toBe(201)
      const designId = d.data.design.id as string
      const sent = await mine("/partners/production/estimate-requests", {
        reference_id: "store-req-1",
        design_id: designId,
        maker_ids: [w.makerA.id, w.makerB.id],
        facets: { technique: "stitching", quantity: 6 },
        order_id: order.id,
      })
      expect(sent.status).toBe(201)
      const requestId = sent.data.estimate_request.id as string
      expect(await mirror()).toMatchObject({ design_id: designId, request_id: requestId, order_id: order.id, state: null })
      // order_id stayed on the store: JYT never saw it.
      const jytRow = (await (c.resolve(JYT_LINK_MODULE) as any).listLinkProductionJobs({ reference_id: "store-req-1" }))[0]
      expect(JSON.stringify(jytRow)).not.toContain(order.id)

      await api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 800 }, w.makerA.headers)
      const listed = await mine(`/partners/production/designs/${designId}/estimate-requests`)
      const est = (listed.data.estimate_requests[0].estimates as any[]).find((e) => e.maker.id === w.makerA.id)
      const took = await mine(`/partners/production/estimate-requests/${requestId}/accept`, { response_id: est.response_id })
      expect(took.status).toBe(200)
      expect((await sync()).changed).toEqual([{ reference_id: "store-req-1", from: null, to: "awaiting_payment" }])

      const paid = await mine(`/partners/production/bills/${took.data.bill.id}/pay`, {})
      expect(paid.data.paid_by).toBe("house_ledger")
      expect((await mine("/partners/production/sync", {})).data.changed).toEqual([
        { reference_id: "store-req-1", from: "awaiting_payment", to: "with_maker" },
      ])
      const m1 = await mirror()
      expect(m1).toMatchObject({ state: "with_maker", job_id: took.data.job_id, bill_id: took.data.bill.id })
      expect(m1.maker_run_id).toBeTruthy()

      // The buyer hears "in production" from the store, once.
      const notifications: any = c.resolve(Modules.NOTIFICATION)
      const told = async () => {
        for (let i = 0; i < 40; i++) {
          const rows = (await notifications.listNotifications({ to: buyer })).filter((n: any) => n.template === "order-in-production")
          if (rows.length) return rows
          await sleep(250)
        }
        return []
      }
      expect(await told()).toHaveLength(1)
      expect((await mirror()).buyer_told_in_production_at).toBeTruthy()
      expect((await sync()).changed).toEqual([])

      await makeIt(w, m1.maker_run_id)
      events.length = 0
      expect((await syncUntilChange()).changed).toEqual([{ reference_id: "store-req-1", from: "with_maker", to: "awaiting_check" }])
      expect(events).toEqual([PRODUCTION_EVENTS.STATUS_CHANGED, PRODUCTION_EVENTS.QUALITY_CHECK_DUE])

      const qc = await mine(`/partners/production/jobs/${took.data.job_id}/quality-check`, { reference_id: "store-qc-1", result: "passed" })
      expect(qc.status).toBe(200)
      const set = await mine(`/partners/production/runs/${m1.maker_run_id}/send-to`, { location_id: w.silaHome })
      expect(set.data).toMatchObject({ send_to_location_id: w.silaHome })
      expect((await mine(`/partners/production/runs/${m1.maker_run_id}/send-to`, { location_id: w.otherHome })).status).toBe(400)

      const shipped = await fail(api.post(`/partners/production-runs/${m1.maker_run_id}/transfers`, { quantity: 6, reason: "stock" }, w.makerA.headers))
      const transferId = shipped.data.goods_transfer.transfer_id as string
      events.length = 0
      expect((await syncUntilChange()).changed).toEqual([{ reference_id: "store-req-1", from: "awaiting_check", to: "shipped" }])
      expect(events).toEqual([PRODUCTION_EVENTS.STATUS_CHANGED, PRODUCTION_EVENTS.GOODS_SHIPPED])

      const transfers = await mine(`/partners/production/runs/${m1.maker_run_id}/transfers`)
      expect(transfers.data.transfers.map((t: any) => t.id)).toContain(transferId)
      const rec = await mine(`/partners/production/runs/${m1.maker_run_id}/transfers/${transferId}/receive`, { received_quantity: 6 })
      expect(rec.data.receipt).toMatchObject({ already_received: false, received_quantity: 6 })
      events.length = 0
      expect((await syncUntilChange()).changed).toEqual([{ reference_id: "store-req-1", from: "shipped", to: "received" }])
      expect(events).toEqual([PRODUCTION_EVENTS.STATUS_CHANGED, PRODUCTION_EVENTS.GOODS_RECEIVED])

      // JYT's errors come back as JYT said them.
      expect((await mine("/partners/production/bills/pbill_nope/pay", {})).status).toBe(404)
      const listedJobs = await mine("/partners/production")
      expect(listedJobs.data.jobs.map((j: any) => [j.reference_id, j.state])).toEqual([["store-req-1", "received"]])
      expect(await told()).toHaveLength(1)
    })
  })
})
