/**
 * A sample's price as decided on 2026-12-31, and two things landing at once.
 * Real routes, invented figures.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-sample-decisions
 */
import { Modules } from "@medusajs/framework/utils"

import { estimateRequestLockKey } from "../../src/lib/sample-stage"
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

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api as any, getContainer)

  /** Runs `send` up to the request's lock, does `meanwhile`, then lets it go on. */
  const overtaken = async (requestId: string, send: () => Promise<any>, meanwhile: () => Promise<unknown>) => {
    let answer: Promise<any> = Promise.resolve()
    await (getContainer().resolve(Modules.LOCKING) as any).execute([estimateRequestLockKey(requestId)], async () => {
      answer = send()
      await new Promise((r) => setTimeout(r, 1500))
      await meanwhile()
    })
    return answer
  }

  it("1.75 m of a 420 cloth and a price of 350: both halves are on the 3 m billed, or on the 1.75 m at the maker", async () => {
    for (const [held, base, half, total] of [[0, 1610, 161, 2932], [11.8, 1085, 108.5, 2302]]) {
      const t = await w.setup({ cost: 420, metres: 1.75, held })
      const request = await t.ask()
      await t.price(request.id, { unit_price: 350 })
      const p = (await t.read(request.id)).estimates[0].sample_price
      const [cloth] = p.fabric
      expect([cloth.cost + p.job.making_amount, p.job.maker_extra_amount, cloth.fee + p.job.jyt_fee_amount]).toEqual([base, half, half])
      expect(base + 2 * half + p.job.pattern_amount).toBe(total)
      // What the maker is told is what they get.
      const seen = (await api.get(`/partners/inquiries/${request.id}`, t.maker.headers)).data.response.sample_price
      expect(seen).toMatchObject({ your_extra: half, you_receive: 1350 + half })
      const took = await t.accept(request, { expected_amount: p.job.amount })
      expect(await w.jobRow(took.data.job_id)).toMatchObject({ maker_extra_amount: half, maker_amount: 1350 + half })
    }
  })

  it("two samples accepted, one paid: the pattern is paid once, and the other is accepted again without it", async () => {
    const t = await w.setup()
    const first = await t.accepted()
    const second = await t.accepted()
    const pattern = async (id: string) => Number((await w.jobRow(id)).pattern_amount)
    // Nobody knows yet which one is made.
    expect([await pattern(first.jobId), await pattern(second.jobId)]).toEqual([1000, 1000])
    await w.payBill(second.billId)

    expect(await w.jobRow(second.jobId)).toMatchObject({ status: "sent" })
    expect((await w.jobRow(first.jobId)).status).toBe("cancelled")
    expect((await w.bills().retrievePurchaseBill(first.billId)).status).toBe("cancelled")
    const again = await t.read(first.request.id)
    expect(again.estimates[0]).toMatchObject({ accepted_at: null, state: "firm", sample_price: { pattern_made_before: true, job: { pattern_amount: 0 } } })
    const took = await t.accept(again)
    expect(took.status).toBe(201)
    await w.payBill(took.data.bill.id)
    const live = (await w.bills().listPurchaseBillJobs({ design_id: t.designId })).filter((j: any) => j.status !== "cancelled")
    expect(live.map((j: any) => Number(j.pattern_amount)).sort()).toEqual([0, 1000])
  })

  it("a figure the maker gave before the first sample was paid does not ask for a second pattern", async () => {
    const t = await w.setup()
    const first = await t.accepted({ pattern_fee: 900 })
    const second = await t.ask()
    // The form sends the pattern's figure with every price while none is made.
    await t.price(second.id, { pattern_fee: 900 })
    await w.payBill(first.billId)
    expect((await t.read(second.id)).estimates[0].sample_price.job.pattern_amount).toBe(0)
  })

  it("no cloth in stock: accepted all the same, told what waits and how long, and the cloth is taken once it is here", async () => {
    const t = await w.setup({ stock: 0 })
    const query: any = getContainer().resolve("query")
    const { data } = await query.graph({ entity: "inventory_item", fields: ["raw_materials.id"], filters: { id: t.plain.id } })
    await (getContainer().resolve("raw_materials") as any).updateRawMaterials({ id: [data[0].raw_materials].flat()[0].id, lead_time_days: 25 })
    const request = await t.ask()
    await t.price(request.id)
    const waits = [{ name: "Edge cloth", metres_needed: 2, metres_ready: 0, price_per_metre: 600, cost: 1800, wait_days: 25 }]
    expect((await t.read(request.id)).estimates[0].sample_price).toMatchObject({ total: null, fabric: [], fabric_waiting: waits })
    // The maker sees neither the price nor the stock.
    const seen = (await api.get(`/partners/inquiries/${request.id}`, t.maker.headers)).data.response.sample_price
    expect(seen).toMatchObject({ your_extra: 220, fabric_extra_to_come: false })
    expect(JSON.stringify(seen)).not.toMatch(/waiting|(?<![\dA-Z])(600|1800)(?![\dA-Z])/)

    const took = await t.accept(request)
    expect(took.status).toBe(201)
    expect(took.data.fabric_waiting).toMatchObject(waits)
    // Paid for before the cloth came: it can still be taken for this sample.
    await w.payBill(took.data.bill.id)
    // It is here: another sample in the same cloth is priced in full again.
    const [level] = await t.inventory.listInventoryLevels({ inventory_item_id: t.plain.id })
    await t.inventory.updateInventoryLevels([{ inventory_item_id: t.plain.id, location_id: level.location_id, stocked_quantity: 40 }])
    const line = (await t.attach({ quantity: 3, sample_response_id: request.estimates[0].response_id })).data.material
    expect(line).toMatchObject({ quantity: 3, cost_amount: 1800, fee_amount: 180 })
    const next = await t.ask()
    await t.price(next.id)
    const now = (await t.read(next.id)).estimates[0].sample_price
    expect(now).toMatchObject({ fabric_waiting: [], fabric_not_priced: [], fabric: [{ taken: false, metres_billed: 3 }], job: { maker_extra_amount: 220 } })
  })

  it("cloth without any price cannot be accepted: the maker's 10% on it would be lost", async () => {
    const t = await w.setup()
    const request = await t.ask()
    await t.price(request.id)
    const query: any = getContainer().resolve("query")
    const { data } = await query.graph({ entity: "inventory_item", fields: ["raw_materials.id"], filters: { id: t.plain.id } })
    await (getContainer().resolve("raw_materials") as any).updateRawMaterials({ id: [data[0].raw_materials].flat()[0].id, unit_cost: null })
    const took = await t.accept(request)
    expect([took.status, took.data.message]).toEqual([400, expect.stringMatching(/no price for Edge cloth now/)])
    expect((await t.read(request.id)).estimates[0].accepted_at).toBeNull()
  })

  it("two samples paid at the same moment: one pattern is paid, or JYT is told", async () => {
    const t = await w.setup()
    const both = [await t.accepted(), await t.accepted()]
    await Promise.all(both.map((s) => w.payBill(s.billId).catch(() => null)))
    const live = (await w.bills().listPurchaseBillJobs({ design_id: t.designId })).filter((j: any) => j.status !== "cancelled")
    expect(live.length).toBeGreaterThan(0)
    const patterns = live.filter((j: any) => Number(j.pattern_amount) > 0).length
    const told = (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ channel: "feed" }, { take: 200 })).filter((n: any) =>
      /pattern may be paid twice/.test(n.data?.title ?? "")
    )
    expect(patterns === 1 || told.length > 0).toBe(true)
  })

  it("cloth taken before but too little: the rest is a line of its own, and the two make the price", async () => {
    const t = await w.setup()
    const request = await t.ask({}, 3)
    await t.price(request.id)
    await t.attach({ quantity: 3 })
    const p = (await t.read(request.id)).estimates[0].sample_price
    expect(p.fabric.map((f: any) => [f.taken, f.metres_used, f.metres_billed])).toEqual([[true, 6, 3], [false, 0, 3]])
    // 10% of 6 m at 600 and of 3 pieces at 400.
    expect(p.job.maker_extra_amount).toBe(480)
    expect(p.total).toBe(p.job.amount + p.fabric[0].amount + p.fabric[1].amount)
  })

  it("a roll taken for the whole order does not raise the sample's 10%", async () => {
    const t = await w.setup()
    const request = await t.ask()
    await t.price(request.id)
    await t.attach({ quantity: 20 })
    expect((await t.read(request.id)).estimates[0].sample_price.job.maker_extra_amount).toBe(220)
  })

  it("a change of the request and the maker's price never cross", async () => {
    const t = await w.setup()
    const priced = await t.ask()
    const late = await overtaken(
      priced.id,
      () => w.caught(api.post(`${t.base()}/${priced.id}`, { style_text: "With a collar" }, t.producer.headers)),
      () => w.inquiries().updateDesignInquiryResponses({ id: priced.estimates[0].response_id, submitted_at: new Date(), verdict: "can_make" })
    )
    expect([late.status, late.data.message]).toEqual([400, expect.stringMatching(/already sent a price/)])
    expect((await t.read(priced.id)).facets.style_text ?? null).toBeNull()

    const changed = await t.ask()
    const old = await overtaken(
      changed.id,
      () => t.price(changed.id),
      () => w.inquiries().updateDesignInquiries({ id: changed.id, brief_note: "French seams, please" })
    )
    expect([old.status, old.data.message]).toEqual([400, expect.stringMatching(/just changed this request/)])
    expect((await t.read(changed.id)).estimates[0].submitted_at).toBeNull()
    expect((await t.price(changed.id)).status).toBe(200)
  })

  it("a sample is not approved while the producer's own report on it is open", async () => {
    const t = await w.setup()
    const s = await t.made()
    await t.check(s.jobId, { result: "passed" })
    const report = await w.caught(
      api.post(`/partners/production-runs/${s.runId}/quality-failures`, { quantity: 1, reason: "The seam opened in the wash" }, t.producer.headers)
    )
    expect(report.status).toBe(201)
    const early = await t.act(s.request.id, "sample-decision", { decision: "approve" })
    expect([early.status, early.data.message]).toEqual([400, expect.stringMatching(/reported a problem/)])
    expect((await t.read(s.request.id)).sample).toMatchObject({ can_decide: false, full_request_id: null })
    await api.post(`/admin/production-runs/${s.runId}/quality-failures/${report.data.quality_failure.id}/resolve`, { action: "waive" }, t.admin)
    expect((await t.act(s.request.id, "sample-decision", { decision: "approve" })).status).toBeLessThan(300)
  })

  it("JYT cannot put a sample before a price without being told so, nor send one whose cloth has no metres", async () => {
    const t = await w.setup()
    const staff = (body: any) => w.caught(api.post(`/admin/partners/${t.producer.id}/designs/${t.designId}/estimate-requests`, body, t.admin))
    const before = await staff(t.askBody({ instead_of_response_id: "resp_1" }))
    expect([before.status, before.data.message]).toEqual([400, expect.stringMatching(/instead_of_response_id/)])
    const noMetres = await staff(t.askBody({ facets: { materials: [{ ...t.material(), metres_per_piece: null }] } }))
    expect([noMetres.status, noMetres.data.message]).toEqual([400, expect.stringMatching(/how much Edge cloth one piece needs/)])
    expect(await t.list()).toHaveLength(0)
    expect((await staff(t.askBody())).status).toBe(201)
  })
})
