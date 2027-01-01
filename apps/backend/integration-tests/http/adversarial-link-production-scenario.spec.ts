/**
 * ADVERSARIAL round 3 — production over the link, JYT side (#3125).
 *
 * One process plays both sides, as the builder's spec does. Each test asserts
 * what SHOULD happen; a bug is an it.todo naming the file:line, its repro kept
 * as it.skip — the fixer removes `.skip` and it must pass.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-link-production-scenario.spec.ts
 */
import { generateKeyPairSync, randomUUID } from "node:crypto"
import jwt from "jsonwebtoken"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { __resetLinkJtis, linkRequest, signLinkToken } from "../../src/lib/jyt-link"
import { HOUSE_WAIVER_BY, houseChargeRef } from "../../src/lib/jyt-link-production"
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

  describe("adversarial: production over the link, JYT side (#3125)", () => {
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

    const designBody = (ref: string, name = "Marlo top") => ({ reference_id: ref, name, description: "silk top", design_type: "Original", priority: "High" })

    it("one reference_id sent again with a DIFFERENT body is refused, never answered with the first result", async () => {
      const w = await world()
      const first = await link("/link/production/designs", designBody("design-ref-1", "Marlo top"))
      expect(first.status).toBe(200)
      // Same reference, another design entirely.
      const other = await link("/link/production/designs", designBody("design-ref-1", "Gulab kurta"))
      // eslint-disable-next-line no-console
      console.log(`[adversarial] design ref reused with another name → ${other.status} replayed=${other.data?.replayed} id same=${other.data?.design?.id === first.data.design.id}`)
      expect(other.status).toBe(409)
      expect(other.data?.message).toMatch(/already used for a different request/)
      // The same request again is still a plain replay.
      const again = await link("/link/production/designs", designBody("design-ref-1", "Marlo top"))
      expect(again.data).toMatchObject({ replayed: true, design: { id: first.data.design.id } })

      // Same estimate-request reference pointed at a second design of the caller's.
      const d2 = await link("/link/production/designs", designBody("design-ref-2", "Second top"))
      const r1 = await link("/link/production/estimate-requests", {
        reference_id: "req-ref-1",
        design_id: first.data.design.id,
        maker_ids: [w.makerA.id],
        facets: { technique: "stitching", quantity: 6 },
      })
      expect(r1.status).toBe(200)
      const r2 = await link("/link/production/estimate-requests", {
        reference_id: "req-ref-1",
        design_id: d2.data.design.id,
        maker_ids: [w.makerB.id],
        facets: { technique: "stitching", quantity: 60 },
      })
      // eslint-disable-next-line no-console
      console.log(`[adversarial] request ref reused for another design → ${r2.status} replayed=${r2.data?.replayed} design=${r2.data?.estimate_request?.design_id ?? "?"}`)
      expect(r2.status).toBe(409)
    })

    it("a quality check's reference sent again with the opposite result is refused, not silently answered 'passed'", async () => {
      const w = await world()
      await (w.container.resolve(JYT_LINK_MODULE) as any).createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      const { billId, jobId } = await upToAccepted(w, "qcref")
      expect((await link(`/link/production/bills/${billId}/pay`, {})).status).toBe(200)
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)
      const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
      await makeIt(w, job.production_run_id)
      await until("request-qcref", "awaiting_check")
      const passed = await link(`/link/production/jobs/${jobId}/quality-check`, { reference_id: "qc-1", result: "passed" })
      expect(passed.status).toBe(200)
      const flipped = await link(`/link/production/jobs/${jobId}/quality-check`, { reference_id: "qc-1", result: "failed", notes: "seams open" })
      // eslint-disable-next-line no-console
      console.log(`[adversarial] qc ref reused with 'failed' → ${flipped.status} replayed=${flipped.data?.replayed} outcome=${flipped.data?.check?.outcome}`)
      expect(flipped.status).toBe(409)
      expect(flipped.data?.message).toMatch(/already used for a different request/)
      // A failure under its OWN reference is a new request: refused now only because the check is closed.
      expect((await link(`/link/production/jobs/${jobId}/quality-check`, { reference_id: "qc-1", result: "passed" })).data.replayed).toBe(true)
    })

    it("the same reference_id from two instances makes two separate designs, one each", async () => {
      const w = await world()
      const mine = await link("/link/production/designs", designBody("shared-ref"))
      asInstance(w.other, OTHER_KEYS, OTHER_AUD)
      const theirs = await link("/link/production/designs", designBody("shared-ref"))
      asInstance(w.sila, SILA_KEYS, SILA_AUD)
      expect([mine.status, theirs.status]).toEqual([200, 200])
      expect(theirs.data.replayed).toBe(false)
      expect(theirs.data.design.id).not.toBe(mine.data.design.id)
      expect(theirs.data.design.owner_partner_id).toBe(w.other.id)
    })

    it("house store: two pays at the same moment charge the ledger once", async () => {
      const w = await world()
      const link_: any = w.container.resolve(JYT_LINK_MODULE)
      await link_.createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      const { billId } = await upToAccepted(w, "racepay")
      const [a, b, c] = await Promise.all([1, 2, 3].map(() => link(`/link/production/bills/${billId}/pay`, {})))
      expect([a.status, b.status, c.status]).toEqual([200, 200, 200])
      const entries = await link_.listLinkDepositEntries({ partner_id: w.sila.id })
      expect(entries.map((e: any) => Number(e.amount))).toEqual([-4800])
    })

    it("house store switched off between accept and pay: the pay goes by PayU and writes nothing to the ledger", async () => {
      const w = await world()
      const link_: any = w.container.resolve(JYT_LINK_MODULE)
      const account = await link_.createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      const { billId } = await upToAccepted(w, "houseoff")
      await link_.updateLinkAccounts({ id: account.id, house: false })
      const paid = await link(`/link/production/bills/${billId}/pay`, {})
      expect(paid.status).toBe(200)
      expect(paid.data.paid_by).toBe("payu")
      expect(await link_.listLinkDepositEntries({ partner_id: w.sila.id })).toHaveLength(0)
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)
      expect((await bills.listPurchaseBillPayments({ bill_id: billId })).filter((p: any) => p.status === "waived")).toHaveLength(0)
    })

    const ledger = async (w: World) => {
      const entries = await (w.container.resolve(JYT_LINK_MODULE) as any).listLinkDepositEntries({ partner_id: w.sila.id })
      return { entries, balance: entries.reduce((s: number, e: any) => s + Number(e.amount), 0) }
    }
    const adminHeaders = async (w: World) => {
      const { createAdminUser, getAuthHeaders } = await import("../helpers/create-admin-user")
      await createAdminUser(w.container)
      return getAuthHeaders(api)
    }

    it("house store: JYT cancels the maker's run before anything is made → the job is credited and the ledger gets ₹4,800 back, once", async () => {
      const w = await world()
      await (w.container.resolve(JYT_LINK_MODULE) as any).createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      const { billId } = await upToAccepted(w, "housecancel")
      expect((await link(`/link/production/bills/${billId}/pay`, {})).data.house.charged_now).toBe(4800)
      expect((await ledger(w)).balance).toBe(-4800)
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)
      const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
      const admin = await adminHeaders(w)
      const cancel = await fail(api.post(`/admin/production-runs/${job.production_run_id}/cancel`, { reason: "house cancelled" }, admin))
      expect(cancel.status).toBeLessThan(300)
      let l = await ledger(w)
      for (let i = 0; i < 40 && l.balance !== 0; i++) {
        await sleep(250)
        l = await ledger(w)
      }
      expect(l.balance).toBe(0)
      expect(l.entries.map((e: any) => [e.kind, Number(e.amount)]).sort()).toEqual([["charge", -4800], ["refund", 4800]])
      const credits = (await bills.listPurchaseBillAdjustments({ bill_id: billId })).filter((a: any) => a.reason === "run_cancelled")
      expect(credits.map((c: any) => Number(c.amount))).toEqual([4800])
      expect((await bills.retrievePurchaseBillJob(job.id)).status).toBe("cancelled")
      // Pay again, read status, cancel again: nothing more is written.
      await link(`/link/production/bills/${billId}/pay`, {})
      await link("/link/production/status")
      await fail(api.post(`/admin/production-runs/${job.production_run_id}/cancel`, { reason: "again" }, admin))
      await sleep(1000)
      expect((await ledger(w)).entries).toHaveLength(2)
      expect((await bills.listPurchaseBillAdjustments({ bill_id: billId })).filter((a: any) => a.reason === "run_cancelled")).toHaveLength(1)
    })

    it("house store: run cancelled after 2 of 6 pieces were made → only the unmade ₹3,200 comes back", async () => {
      const w = await world()
      await (w.container.resolve(JYT_LINK_MODULE) as any).createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      const { billId } = await upToAccepted(w, "housepartial")
      await link(`/link/production/bills/${billId}/pay`, {})
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)
      const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
      const runs: any = w.container.resolve("production_runs")
      await runs.updateProductionRuns({ id: job.production_run_id, produced_quantity: 2 })
      const admin = await adminHeaders(w)
      expect((await fail(api.post(`/admin/production-runs/${job.production_run_id}/cancel`, { reason: "stopped" }, admin))).status).toBeLessThan(300)
      let l = await ledger(w)
      for (let i = 0; i < 40 && l.balance === -4800; i++) {
        await sleep(250)
        l = await ledger(w)
      }
      expect(l.balance).toBe(-1600)
    })

    it("house store: withdraw over the link after the house pay, before the maker starts → reopened, bill cancelled, ledger back to 0; once started → refused", async () => {
      const w = await world()
      await (w.container.resolve(JYT_LINK_MODULE) as any).createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      const { request, billId } = await upToAccepted(w, "housewithdraw")
      await link(`/link/production/bills/${billId}/pay`, {})
      const withdraw = await link(`/link/production/estimate-requests/${request.id}/withdraw`, {})
      expect(withdraw.status).toBe(200)
      expect(withdraw.data.withdrawn).toMatchObject({ bill_id: billId, credited: 4800, house_credited_back: 4800 })
      expect((await ledger(w)).balance).toBe(0)
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)
      expect((await bills.retrievePurchaseBill(billId)).status).toBe("cancelled")
      const inquiries: any = w.container.resolve(DESIGN_INQUIRY_MODULE)
      expect((await inquiries.retrieveDesignInquiry(request.id)).status).toBe("open")
      await sleep(1000)
      expect((await ledger(w)).entries).toHaveLength(2)

      // A second job, which the maker starts: no withdraw any more.
      const second = await upToAccepted(w, "housestarted")
      await link(`/link/production/bills/${second.billId}/pay`, {})
      const [job] = await bills.listPurchaseBillJobs({ bill_id: second.billId })
      for (const step of ["accept", "start"]) {
        expect((await fail(api.post(`/partners/production-runs/${job.production_run_id}/${step}`, {}, w.makerA.headers))).status).toBe(200)
      }
      const refused = await link(`/link/production/estimate-requests/${second.request.id}/withdraw`, {})
      expect(refused.status).toBe(400)
      expect((await ledger(w)).balance).toBe(-4800)
    })

    it("a token signed for one route's body is not accepted on another route with the same body", async () => {
      const w = await world()
      await (w.container.resolve(JYT_LINK_MODULE) as any).createLinkAccounts({ partner_id: w.sila.id, credit_limit: 0, house: true })
      const { request, billId } = await upToAccepted(w, "xroute")
      // A token minted for paying the bill (body {}), used instead to withdraw the acceptance (body {}).
      const token = signLinkToken({}, { method: "POST", path: `/link/production/bills/${billId}/pay` })
      const res = await fetch(`${jytUrl}/link/production/estimate-requests/${request.id}/withdraw`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({}),
      })
      const bills: any = w.container.resolve(ORDER_INVENTORY_MODULE)
      const bill = await bills.retrievePurchaseBill(billId)
      // eslint-disable-next-line no-console
      console.log(`[adversarial] pay-token on withdraw → ${res.status}; bill ${bill.status}`)
      expect(res.status).toBe(401)
      expect(bill.status).not.toBe("cancelled")
      // A token from an instance image that signs no request at all is refused here too.
      const legacy = await fetch(`${jytUrl}/link/production/estimate-requests/${request.id}/withdraw`, {
        method: "POST",
        headers: { authorization: `Bearer ${signLinkToken({})}`, "content-type": "application/json" },
        body: JSON.stringify({}),
      })
      expect(legacy.status).toBe(401)
    })
  })
})
