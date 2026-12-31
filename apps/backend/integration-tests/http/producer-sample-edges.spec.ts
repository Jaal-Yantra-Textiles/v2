/**
 * The sampling flow at its edges, through the real routes: odd amounts, the
 * pattern, the fabric choice, the days a price holds, a sample that failed, odd
 * quantities, JYT sending for a producer, and other producers. What is broken
 * today is in producer-sample-edge-bugs.spec.ts, not here.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-sample-edges
 */
import { generateKeyPairSync } from "node:crypto"

import { __resetLinkJtis, linkRequest } from "../../src/lib/jyt-link"
import { runSampleFaultTimeouts } from "../../src/workflows/design-inquiries/sample-fault"
import { sampleWorld } from "../helpers/sample-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

// No payment provider is ever called from here.
jest.mock("../../src/api/admin/lib/create-payu-link", () => ({
  ...jest.requireActual("../../src/api/admin/lib/create-payu-link"),
  createPayuLink: jest.fn(async (i: any) => ({ payment_link: "https://pay.example/x", invoice_number: i?.invoiceNumber ?? "x" })),
}))
jest.mock("../../src/lib/payments/payu-link-admin", () => ({
  ...jest.requireActual("../../src/lib/payments/payu-link-admin"),
  deactivatePayuLink: jest.fn(async () => undefined),
}))

jest.setTimeout(300 * 1000)
const DAY = 24 * 60 * 60 * 1000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api as any, getContainer)
  type T = Awaited<ReturnType<typeof w.setup>>
  const money = (v: any) => Math.round(Number(v) * 100)
  const patternOf = async (jobId: string) => Number((await w.jobRow(jobId)).pattern_amount)

  describe("money", () => {
    it("odd amounts: one bill is the maker's share, JYT's share, the fabric, GST and the pattern, to the paisa", async () => {
      // 1.75 m at 333.33 already at the maker; stitching 417.35.
      const t = await w.setup({ cost: 333.33, held: 11.8, metres: 1.75 })
      const request = await t.ask()
      await t.price(request.id, { unit_price: 417.35 })
      const p = (await t.read(request.id)).estimates[0].sample_price
      expect(p.fabric).toEqual([
        expect.objectContaining({ metres_used: 1.75, metres_billed: 1.75, at_maker: true, cost: 583.33, fee: 58.33, gst: 32.08, amount: 674 }),
      ])
      // 10% of 583.33 + 417.35 for the maker; JYT: 10% on the cloth's own line, 10% of 417.35 here, GST on top of both, once.
      expect(p.job).toEqual({
        making_amount: 417.35,
        maker_extra_amount: 100.07,
        pattern_amount: 1000,
        maker_amount: 1517.42,
        jyt_fee_amount: 41.74,
        jyt_fee_gst_amount: 2.09,
        rounding: -0.25,
        amount: 1561,
      })
      expect(p.total).toBe(674 + 1561)

      const responseId = request.estimates[0].response_id
      const line = (await t.attach({ earmark_id: t.plain.earmark, quantity: 1.75, sample_response_id: responseId })).data.material
      expect(line).toMatchObject({ quantity: 1.75, amount: 674 })
      const took = await t.accept(request, { jyt_material_line_ids: [line.id], expected_amount: 1561, payment_mode: "deposit", deposit_pct: 37 })
      expect(took.status).toBe(201)
      const bill = await w.bills().retrievePurchaseBill(took.data.bill.id, { relations: ["payments"] })
      expect(Number(bill.total)).toBe(p.total)
      // All the cloth now and 37% of the job; the rest later. Nothing falls between the two.
      expect(Number(bill.first_payment_amount)).toBe(674 + 578)
      await w.payBill(bill.id)
      const job = await w.jobRow(took.data.job_id)
      expect(job.commission_bps).toBe(0)
      const staff = await t.staffJob(job.id)
      expect(staff).toMatchObject({ maker_owed: 1517.42, jyt_commission: 0 })
      expect(staff.bill.due_now).toMatchObject({ kind: "balance", amount: 1561 - 578 })

      const cloth = await w.bills().retrievePurchaseBillMaterial(line.id)
      const jyt = [job.jyt_fee_amount, job.jyt_fee_gst_amount, cloth.fee_amount, cloth.gst_amount].reduce((s, v) => s + money(v), 0)
      const rounding = Math.round((1561 - 1561.25 + 674 - 673.74) * 100)
      expect(money(bill.total)).toBe(money(staff.maker_owed) + jyt + money(cloth.cost_amount) + rounding)
      // What the maker is paid through is the same to the paisa.
      expect(money((await w.runs().retrieveProductionRun(job.production_run_id)).partner_cost_estimate)).toBe(151742)
    })

    it("the 3 m minimum: only for cloth JYT cuts and sends, and only below 3 m", async () => {
      const t = await w.setup({ metres: 1.75 })
      const billed = async (pieces: number) => {
        const r = await t.ask({}, pieces)
        return (await t.read(r.id)).estimates[0].sample_price.fabric[0]
      }
      expect(await billed(1)).toMatchObject({ metres_used: 1.75, metres_billed: 3 })
      expect(await billed(3)).toMatchObject({ metres_used: 5.25, metres_billed: 5.25 })
      // The maker's 10% is on the 3 m billed, as JYT's is: 1,800 + 400.
      const r = await t.ask()
      await t.price(r.id)
      expect((await t.read(r.id)).estimates[0].sample_price.job.maker_extra_amount).toBe(220)
    })

    it("the pattern: again for another design, once when the first was taken back and asked again", async () => {
      const t = await w.setup()
      const first = await t.accepted()
      expect(await patternOf(first.jobId)).toBe(1000)
      const other = await t.newDesign("Edge kurta", [t.plain.id])
      expect(await patternOf((await t.accepted({}, other)).jobId)).toBe(1000)

      expect((await t.act(first.request.id, "withdraw")).status).toBe(200)
      expect((await t.act(first.request.id, "cancel", { reason: "Later" })).status).toBe(200)
      const again = await t.paid()
      expect(await patternOf(again.jobId)).toBe(1000)
      const live = (await w.bills().listPurchaseBillJobs({ design_id: t.designId })).filter((j: any) => j.status !== "cancelled")
      expect(live.map((j: any) => Number(j.pattern_amount))).toEqual([1000])
      expect(await patternOf((await t.accepted()).jobId)).toBe(0)
    })
  })

  describe("the fabric", () => {
    const choice = async (t: T, dyedStock: number) => {
      const dyed = (await t.cloth("Edge dyed", { cost: 1000, stock: dyedStock })).id
      await api.post(`/admin/designs/${t.designId}/inventory`, { inventoryIds: [dyed] }, t.admin)
      const request = await t.ask({ pick_one_fabric: true, facets: { materials: [t.material(), t.material(dyed, "Edge dyed")] } })
      await t.price(request.id)
      return { dyed, request }
    }

    it("picking twice, or again after accepting, changes nothing", async () => {
      const t = await w.setup()
      const { request } = await choice(t, 40)
      const pick = () => t.act(request.id, "fabric", { inventory_item_id: t.plain.id })
      const two = await Promise.all([pick(), pick()])
      expect(two.map((r) => r.status)).toEqual([200, 200])
      const took = await t.accept(request)
      expect(took.status).toBe(201)
      const same = await pick()
      expect(same.data).toMatchObject({ accept_again: false, estimate_request: { fabric_pick: { picked_id: t.plain.id } } })
      expect(same.data.estimate_request.estimates[0].accepted_at).toBeTruthy()
      expect((await w.bills().retrievePurchaseBill(took.data.bill.id)).status).toBe("awaiting_payment")
    })

    it("less in stock than the sample needs: said before accepting, and it can still be accepted", async () => {
      const t = await w.setup()
      const { dyed, request } = await choice(t, 1)
      const picked = await t.act(request.id, "fabric", { inventory_item_id: dyed })
      expect(picked.status).toBe(200)
      const row = picked.data.estimate_request.fabric.find((f: any) => f.inventory_item_id === dyed)
      expect(row).toMatchObject({ ready: 1, asked: { metres: 2, state: "woven_to_order", missing: 1 } })
      expect((await t.accept(request)).status).toBe(201)
    })

    it("a full order larger than the stock: 6 can be made now, 54 wait", async () => {
      const t = await w.setup({ stock: 12 })
      const request = await t.ask()
      const [row] = (await t.read(request.id)).fabric
      expect(row).toMatchObject({ ready: 12, asked: { state: "in_stock", missing: 0 }, full: { metres: 120, state: "woven_to_order", missing: 108 } })
      const now = Math.floor(row.ready / 2)
      expect([now, request.full_quantity - now]).toEqual([6, 54])
      await t.price(request.id)
      expect((await t.accept(request)).status).toBe(201)
    })
  })

  describe("how long the full order's price holds", () => {
    const approved = async (until?: Date) => {
      const t = await w.setup()
      const s = await t.made()
      expect((await t.check(s.jobId, { result: "passed" })).status).toBe(201)
      if (until) {
        const [price] = await w.inquiries().listDesignInquiryPrices({ response_id: s.request.estimates[0].response_id })
        await w.inquiries().updateDesignInquiryPrices({ id: price.id, firm_until: until })
      }
      const before = Date.now()
      const done = await t.act(s.request.id, "sample-decision", { decision: "approve" })
      expect(done.status).toBeLessThan(300)
      return { ...t, before, after: Date.now(), full: done.data.full_requests[0] }
    }

    it("14 days after the approval, whatever the clock's zone; accepted in the last minute, refused a second after", async () => {
      const t = await approved()
      const [e] = t.full.estimates
      const until = new Date(e.firm_until).getTime()
      // Exactly 14 times 24 hours from the press, not the end of a day anywhere.
      expect(until).toBeGreaterThanOrEqual(t.before + 14 * DAY)
      expect(until).toBeLessThanOrEqual(t.after + 14 * DAY)
      expect(e.firm_until).toMatch(/Z$/)

      const set = (at: number) => w.inquiries().updateDesignInquiryResponses({ id: e.response_id, firm_until: new Date(at) })
      await set(Date.now() - 1000)
      const late = await t.accept(t.full)
      expect(late.status).toBe(400)
      expect(late.data.message).toMatch(/run out/)
      expect((await t.read(t.full.id)).estimates[0]).toMatchObject({ state: "expired", accepted_at: null })
      await set(Date.now() + 60_000)
      const took = await t.accept(t.full)
      expect(took.status).toBe(201)
      expect(took.data.bill.total).toBe(60 * 350)
    })

    it("approved after the maker's own date: the maker is asked again, and nothing can be accepted until they answer", async () => {
      const t = await approved(new Date(Date.now() - 1000))
      expect(t.full.estimates[0]).toMatchObject({ state: "awaiting", unit_price: null, from_rate_card: { unit_price: 350 } })
      expect((await t.accept(t.full)).data.message).toMatch(/not sent/)
      // Theirs to price anew, also higher.
      expect((await t.price(t.full.id, { unit_price: 375, full_order: undefined })).status).toBe(200)
      expect((await t.accept(t.full)).data.bill.total).toBe(60 * 375)
    })
  })

  describe("a sample that is not right", () => {
    it("while it is open the full order can neither follow nor be stopped, also during the second try", async () => {
      const t = await w.setup()
      const s = await t.made()
      await t.check(s.jobId, { result: "failed", notes: "Crooked hem" })
      const both = async () => {
        for (const decision of ["approve", "stop"]) {
          const r = await t.act(s.request.id, "sample-decision", { decision })
          expect(r.status).toBe(400)
          expect(r.data.message).toMatch(/Check the sample first/)
        }
        expect((await t.list()).filter((r) => r.sample_of_request_id)).toHaveLength(0)
      }
      await both()
      const bill = await w.bills().retrievePurchaseBill(s.billId)
      expect((await t.reply(s.jobId, { my_mistake: true })).data.reply.outcome).toBe("rework")
      await both()
      // Made again at the maker's cost: the same bill, the same pay, no second pattern.
      expect((await w.bills().retrievePurchaseBill(s.billId)).total).toEqual(bill.total)
      expect(await t.staffJob(s.jobId)).toMatchObject({ maker_owed: 1620, state: "rework", payout_hold: { reason: "awaiting_quality_check" } })
      expect(await w.bills().listPurchaseBillJobs({ design_id: t.designId })).toHaveLength(1)
    })

    it("the two days' job does nothing once the maker answered, however late it runs", async () => {
      const month = new Date(Date.now() + 30 * DAY)
      const t = await w.setup()
      const s = await t.made()
      await t.check(s.jobId, { result: "failed", notes: "Crooked hem" })
      for (let i = 0; i < 2; i++) expect((await runSampleFaultTimeouts(getContainer())).with_jyt).not.toContain(s.jobId)
      await t.reply(s.jobId, { my_mistake: true })
      expect((await runSampleFaultTimeouts(getContainer(), month)).with_jyt).not.toContain(s.jobId)
      expect(await t.staffJob(s.jobId)).toMatchObject({ state: "rework", fault: null })

      // The same for a no: JYT has it already, and it is not handed over twice or written down as silence.
      const row = await w.jobRow(s.jobId)
      await api.post(`/partners/assigned-tasks/${row.rework_task_id}/finish`, {}, t.maker.headers)
      await w.checkable(s.jobId)
      await t.check(s.jobId, { result: "failed", notes: "Still crooked" })
      await t.reply(s.jobId, { my_mistake: false, note: "It follows the drawing" })
      expect((await runSampleFaultTimeouts(getContainer(), month)).with_jyt).not.toContain(s.jobId)
      const now = await t.staffJob(s.jobId)
      expect(now.state).toBe("fault_with_jyt")
      expect(now.checks.map((c: any) => c.fault_answer).filter(Boolean)).toEqual(["agreed", "disagreed"])
    })

    it("the maker's pay waits while the producer's report after a pass is open", async () => {
      const t = await w.setup()
      const s = await t.made()
      await t.check(s.jobId, { result: "passed" })
      expect((await t.staffJob(s.jobId)).payout_hold).toBeNull()
      const report = await w.caught(
        api.post(`/partners/production-runs/${s.runId}/quality-failures`, { quantity: 1, reason: "The seam opened in the wash" }, t.producer.headers)
      )
      expect(report.status).toBe(201)
      expect((await t.staffJob(s.jobId)).payout_hold).toMatchObject({ reason: "failure_report_open" })
      const settle = await w.caught(
        api.post(`/admin/production-runs/${s.runId}/quality-failures/${report.data.quality_failure.id}/resolve`, { action: "waive" }, t.admin)
      )
      expect(settle.status).toBeLessThan(300)
      expect(await t.staffJob(s.jobId)).toMatchObject({ payout_hold: null, maker_owed: 1620 })
    })
  })

  describe("quantities and sizes", () => {
    it("refuses a sample of none, of part of a piece, or not smaller than the order, from the producer and from JYT", async () => {
      const t = await w.setup()
      const staff = (body: any) =>
        w.caught(api.post(`/admin/partners/${t.producer.id}/designs/${t.designId}/estimate-requests`, body, t.admin))
      for (const [pieces, full] of [[0, 60], [-1, 60], [1.5, 60], [60, 60], [61, 60], [1, null], [1, 0]] as const) {
        const got = [await t.send({ full_quantity: full }, pieces), await staff(t.askBody({ full_quantity: full }, pieces))]
        expect([pieces, full, ...got.map((r) => r.status)]).toEqual([pieces, full, 400, 400])
      }
      expect(await t.list()).toHaveLength(0)
      expect((await t.ask({ full_quantity: 2 })).full_quantity).toBe(2)
    })

    it("the order's quantity and sizes do not move once a price is in; the maker's price stays the answer to what was asked", async () => {
      const t = await w.setup()
      await api.post(`/partners/designs/${t.designId}/sizes`, { size_label: "M", measurements: { chest: 100 } }, t.producer.headers)
      await api.post(`/partners/designs/${t.designId}/sizes`, { size_label: "L", measurements: { chest: 108 } }, t.producer.headers)
      const request = await t.ask({ facets: { sizes: [{ label: "M", pieces: 1 }], full_sizes: [{ label: "M", pieces: 20 }, { label: "L", pieces: 40 }] } })
      const amend = (body: any) => w.caught(api.post(`${t.base()}/${request.id}`, body, t.producer.headers))
      expect((await amend({ full_quantity: 600 })).status).toBe(400)
      expect((await amend({ full_sizes: [{ label: "M", pieces: 600 }] })).data.message).toMatch(/add up to 600/)
      await t.price(request.id)
      expect((await amend({ full_sizes: [{ label: "M", pieces: 60 }] })).data.message).toMatch(/already sent a price/)

      // The design's sizes change while the sample is on its way.
      const edit = await w.caught(
        api.put(`/partners/designs/${t.designId}`, { size_sets: [{ size_label: "M", measurements: { chest: 90 } }, { size_label: "XL", measurements: { chest: 120 } }] }, t.producer.headers)
      )
      expect(edit.status).toBe(200)
      const sent = [{ label: "M", pieces: 20, measurements: { chest: 100 }, unit: "cm" }, { label: "L", pieces: 40, measurements: { chest: 108 }, unit: "cm" }]
      expect(await t.read(request.id)).toMatchObject({ full_quantity: 60, facets: { sizes: [{ label: "M", measurements: { chest: 100 } }], full_sizes: sent } })
      expect((await api.get(`/partners/inquiries/${request.id}`, t.maker.headers)).data.inquiry.facets.full_sizes).toEqual(sent)

      const took = await t.accept(request)
      await w.payBill(took.data.bill.id)
      const { production_run_id: runId } = await w.jobRow(took.data.job_id)
      await w.finishJob(t.maker, runId, 1)
      expect((await t.countIn(runId)).status).toBe(200)
      await w.checkable(took.data.job_id)
      await t.check(took.data.job_id, { result: "passed" })
      const [full] = (await t.act(request.id, "sample-decision", { decision: "approve" })).data.full_requests
      expect(full.facets).toMatchObject({ quantity: 60, sizes: sent })
      expect(full.estimates[0].total).toBe(60 * 350)
    })
  })

  describe("who", () => {
    it("JYT sends for a producer: every field arrives, and both read exactly the same", async () => {
      const t = await w.setup()
      await api.post(`/partners/designs/${t.designId}/sizes`, { size_label: "M", measurements: { chest: 100 } }, t.producer.headers)
      const slub = (await t.cloth("Edge slub", { cost: 800, stock: 40 })).id
      await api.post(`/admin/designs/${t.designId}/inventory`, { inventoryIds: [slub] }, t.admin)
      const body = t.askBody({
        note: "Soft collar",
        pick_one_fabric: true,
        facets: {
          materials: [t.material(), t.material(slub, "Edge slub")],
          sizes: [{ label: "M", pieces: 1 }],
          full_sizes: [{ label: "M", pieces: 60 }],
          washing: "washed",
          shrinkage_test: "lab",
          sends_reference_piece: true,
        },
      })
      const path = `/admin/partners/${t.producer.id}/designs/${t.designId}/estimate-requests`
      const byStaff = (await api.post(path, body, t.admin)).data.estimate_request
      const own = (await api.post(t.base(), body, t.producer.headers)).data.estimate_request
      await t.price(byStaff.id)
      const staffSees = (await api.get(path, t.admin)).data.estimate_requests
      expect(staffSees).toEqual(await t.list())
      const [a, b] = [byStaff, own].map(({ purpose, full_quantity, facets, note, fabric, fabric_pick }) => ({ purpose, full_quantity, facets, note, fabric, options: fabric_pick.options }))
      expect(a).toEqual(b)
      expect(a).toMatchObject({ purpose: "sample", full_quantity: 60, note: "Soft collar", facets: { washing: "washed", shrinkage_test: "lab", sends_reference_piece: true } })
      expect([byStaff.sent_by, own.sent_by]).toEqual(["staff", "partner"])
      // Not on a design that is not this producer's.
      const stranger = await w.login("Edge Stranger")
      expect((await w.caught(api.post(`/admin/partners/${stranger.id}/designs/${t.designId}/estimate-requests`, body, t.admin))).status).toBe(404)
      expect((await w.caught(api.get(`/admin/partners/${stranger.id}/designs/${t.designId}/estimate-requests`, t.admin))).status).toBe(404)
    })

    it("another producer, and an invited maker, reach none of it through the partner routes", async () => {
      const t = await w.setup()
      const request = await t.ask({ pick_one_fabric: true })
      await t.price(request.id)
      const stranger = await w.login("Edge Stranger")
      await w.makeProducer(stranger.id)
      const theirs = await t.newDesign("Stranger shirt", [], stranger)
      const before = await t.read(request.id)
      const bodies: [string, any][] = [
        ["accept", { response_id: request.estimates[0].response_id }],
        ["fabric", { inventory_item_id: t.plain.id }],
        ["cancel", {}],
        ["withdraw", {}],
        ["sample-decision", { decision: "approve" }],
      ]
      // For who they are, not for what they sent.
      const turnedAway = (r: any) => [400, 401, 403, 404].includes(r.status) && /not found|only modify designs you created/i.test(r.data.message)
      // The producer's design, and their request pushed through the stranger's own design.
      for (const [who, on] of [[stranger, t.designId], [stranger, theirs], [t.maker, t.designId]] as const) {
        for (const [what, body] of bodies) {
          const r = await t.act(request.id, what, body, on, who)
          expect([what, turnedAway(r)]).toEqual([what, true])
        }
        const amend = await w.caught(api.post(`${t.base(on)}/${request.id}`, { note: "x" }, who.headers))
        expect(turnedAway(amend)).toBe(true)
        const get = await w.caught(api.get(t.base(on), who.headers))
        expect(JSON.stringify(get.data)).not.toContain(request.id)
      }
      expect((await w.caught(api.get(`/partners/inquiries/${request.id}`, stranger.headers))).status).toBe(404)
      expect(await t.read(request.id)).toEqual(before)
    })

    describe("over the link", () => {
      const KEYS = ["JYT_INSTANCE_PROFILE", "JYT_DEDICATED_INSTANCES", "JYT_LINK_PRIVATE_KEY", "JYT_INSTANCE_AUDIENCE", "JYT_LINK_PARTNER_ID", "JYT_LINK_URL"]
      const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]))
      afterEach(() => {
        for (const k of KEYS) {
          if (saved[k] === undefined) delete process.env[k]
          else process.env[k] = saved[k]
        }
        __resetLinkJtis()
      })

      it("another store reaches none of it, and the owner sees the same as in the portal", async () => {
        const t = await w.setup()
        const request = await t.ask()
        await t.price(request.id)
        const other = await w.login("Edge Other Store")
        await w.makeProducer(other.id)
        const stores = [t.producer, other].map((p) => {
          const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
          return {
            id: p.id,
            headers: p.headers,
            audience: `${p.id.toLowerCase()}.test`,
            privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
            publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
          }
        })
        delete process.env.JYT_INSTANCE_PROFILE
        process.env.JYT_LINK_URL = String((api as any).defaults?.baseURL ?? "").replace(/\/+$/, "")
        process.env.JYT_DEDICATED_INSTANCES = JSON.stringify(
          stores.map((s) => ({ partner_id: s.id, audience: s.audience, api_url: `https://${s.audience}`, instance_public_key: s.publicKey }))
        )
        const speakAs = (s: (typeof stores)[number]) => {
          process.env.JYT_LINK_PRIVATE_KEY = s.privateKey
          process.env.JYT_INSTANCE_AUDIENCE = s.audience
          process.env.JYT_LINK_PARTNER_ID = s.id
        }
        const link = (path: string, body?: unknown) =>
          linkRequest(path, { body }).then((data: any) => ({ status: 200, data }), (e: any) => ({ status: e.status as number, data: e.body }))
        const [owner, stranger] = stores
        const responseId = request.estimates[0].response_id

        speakAs(stranger)
        expect((await link(`/link/production/designs/${t.designId}/estimate-requests`)).status).toBe(404)
        expect((await link(`/link/production/estimate-requests/${request.id}/accept`, { response_id: responseId })).status).toBe(404)
        expect((await link(`/link/production/estimate-requests/${request.id}/withdraw`, {})).status).toBe(404)
        // The store's own portal routes: the stranger's store, then a partner who is not that store's.
        const portal = (path: string, body: any, who: { headers: any }) =>
          w.caught(body ? api.post(`/partners/production/${path}`, body, who.headers) : api.get(`/partners/production/${path}`, who.headers))
        for (const who of [stranger, owner]) {
          expect((await portal(`designs/${t.designId}/estimate-requests`, null, who)).status).toBe(404)
          expect((await portal(`estimate-requests/${request.id}/accept`, { response_id: responseId }, who)).status).toBe(404)
          expect((await portal(`estimate-requests/${request.id}/withdraw`, {}, who)).status).toBe(404)
        }
        expect((await t.read(request.id)).estimates[0].accepted_at).toBeNull()

        speakAs(owner)
        const mine = await link(`/link/production/designs/${t.designId}/estimate-requests`)
        expect(mine.data.estimate_requests).toEqual(await t.list())
        // Samples are not asked for over the link: refused, not turned into an ordinary order.
        const sample = await link("/link/production/estimate-requests", { ...t.askBody(), reference_id: "edge-1", design_id: t.designId })
        expect(sample.status).toBe(400)
        expect(await t.list()).toHaveLength(1)
      })
    })
  })
})
