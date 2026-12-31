/**
 * JYT's paid inspection (founder, 2026-12-31): the producer switches it on, sees
 * the amount, pays it on the same bill, the maker sends the pieces to JYT, and
 * the producer decides from our report. Real routes, invented names and figures.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/jyt-inspection
 */
import { transferCost } from "../../src/lib/courier-booking/book"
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

const REPORT = {
  result: "passed",
  notes: "Seams straight, colour even",
  photos: ["https://files.example/front.jpg", "https://files.example/back.jpg"],
  measurements: [{ what: "Chest", asked: 104, found: 103.5, unit: "cm" }],
}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const w = sampleWorld(api as any, getContainer)
  const { caught } = w

  const world = async (o: any = {}) => {
    await w.seedSteps()
    const t = await w.setup(o)
    const inspection = async (requestId: string) => (await api.get(`${t.base()}/${requestId}/inspection`, t.producer.headers)).data.inspection
    const report = (jobId: string, body: any = REPORT) => caught(api.post(`/admin/estimate-jobs/${jobId}/inspection`, body, t.admin))
    /** A full order of 10 in 600-a-metre cloth, 2 m each, at 800 a piece: 8,000 + 13,200 = 21,200. */
    const order = async (over: any = {}, quantity = 10, unit = 800) => {
      const request = await t.ask({ purpose: "production", full_quantity: null, jyt_inspection: true, ...over }, quantity)
      expect((await t.price(request.id, { unit_price: unit, full_order: undefined })).status).toBe(200)
      return request
    }
    const paidOrder = async (over: any = {}) => {
      const request = await order(over)
      const took = await t.accept(request)
      expect(took.status).toBe(201)
      await w.payBill(took.data.bill.id)
      const job = await w.jobRow(took.data.job_id)
      return { request, billId: took.data.bill.id as string, jobId: job.id as string, runId: job.production_run_id as string }
    }
    const stepsOf = async (runId: string): Promise<any[]> => {
      const run = await w.runs().retrieveProductionRun(runId)
      const { data } = await getContainer().resolve("query").graph({ entity: "production_runs", filters: { id: run.id }, fields: ["tasks.*"] })
      return (data[0]?.tasks ?? []).filter(Boolean)
    }
    const waiting = (jobId: string) => w.until(() => w.jobRow(jobId), (j: any) => !!j.inspection_waiting_since)
    const billOf = async (requestId: string) => (await t.read(requestId)).estimates[0].bill
    return { ...t, inspection, report, order, paidOrder, waiting, billOf, stepsOf }
  }

  it("the whole path: on, priced, billed, to JYT, reported, accepted from the report", async () => {
    const t = await world()
    // Before sending: the same amount, from what the form holds.
    const draft = (
      await api.post(
        `/partners/designs/${t.designId}/inspection-price`,
        { quantity: 10, materials: [t.material()], makers: [{ maker_id: t.maker.id, price: 8000 }] },
        t.producer.headers
      )
    ).data.inspection
    const price = { order_value: 21200, bps: 500, fee: 1060, gst: 53, rounding: 0, amount: 1113 }
    expect(draft).toMatchObject({ available: true, sent_to: { name: "JYT" }, quotes: [{ maker_id: t.maker.id, price }] })

    const request = await t.order()
    expect(await t.inspection(request.id)).toMatchObject({ wanted: true, can_change: true, sent_to: { name: "JYT" }, quotes: [{ price }] })
    // The maker reads where the pieces go, never what it costs.
    const seen = (await api.get(`/partners/inquiries/${request.id}`, t.maker.headers)).data
    expect(seen.inquiry.jyt_inspection).toBe(true)
    expect(JSON.stringify(seen)).not.toContain("1113")

    const took = await t.accept(request, { expected_amount: 8000, expected_inspection_amount: 1113 })
    expect(took.status).toBe(201)
    const jobId = took.data.job_id as string
    const bill = await t.billOf(request.id)
    expect(bill).toMatchObject({ total: 9113, inspection: { price, waiting_since: null, reports: [] } })
    expect(bill.due_now.amount).toBe(9113)
    await w.payBill(took.data.bill.id)

    const { production_run_id: runId } = await w.jobRow(jobId)
    expect(await w.runs().retrieveProductionRun(runId)).toMatchObject({
      send_to_kind: "location",
      send_to_location_id: t.store,
      send_to_set_by: "jyt",
    })
    expect((await t.report(jobId)).status).toBe(400) // nothing is made yet

    await w.finishJob(t.maker, runId, 10)
    await t.waiting(jobId)
    const moved = await caught(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 10, reason: "qc" }, t.maker.headers))
    expect([200, 201]).toContain(moved.status)
    expect(moved.data.goods_transfer.to_location_id).toBe(t.store)

    // The fee does not cover the courier: staff say who pays, while a parcel of our own is ours.
    const run = await w.runs().retrieveProductionRun(runId)
    expect(await transferCost(getContainer(), run, t.store, t.maker.id)).toMatchObject({ bearer: null, reason: expect.stringContaining("Another partner hired") })
    expect(await transferCost(getContainer(), { ...run, id: "prod_run_other" }, t.store, t.maker.id)).toMatchObject({ bearer: "jyt" })

    // The producer waits for the report they paid for.
    expect((await t.billOf(request.id)).job_state).toBe("with_jyt_inspection")
    expect((await t.check(jobId, { result: "passed" })).status).toBe(400)
    const listed = (await api.get(`/admin/estimate-jobs?state=with_jyt_inspection`, t.admin)).data
    expect(listed.estimate_jobs.map((j: any) => j.id)).toEqual([jobId])

    // A tick is not a report.
    const steps = await t.stepsOf(runId)
    const step = steps.find((s) => s.title === "JYT Quality Check")
    expect(step).toBeTruthy()
    const ticked = await caught(api.post(`/admin/production-runs/${runId}/tasks/${step.id}`, { status: "completed" }, t.admin))
    expect(ticked.status).toBe(400)
    expect(ticked.data.message).toContain("Record the inspection report")

    // Two people press send: one report.
    const both = await Promise.all([t.report(jobId), t.report(jobId)])
    expect(both.map((r) => r.status).sort()).toEqual([201, 400])
    const after = await t.stepsOf(runId)
    expect(after.find((s) => s.id === step.id).status).toBe("completed")

    const { inspection, job_state } = await t.billOf(request.id)
    expect(job_state).toBe("awaiting_check")
    expect(inspection.reports).toHaveLength(1)
    expect(inspection.reports[0]).toMatchObject(REPORT)
    // The maker does not get it.
    const makers = (await api.get(`/partners/production-runs/${runId}/quality-failures`, t.maker.headers)).data
    expect(JSON.stringify(makers)).not.toContain("Seams straight")

    expect((await t.check(jobId, { result: "passed" })).status).toBe(201)
    expect((await t.billOf(request.id)).job_state).toBe("checked")
  })

  it("above 1,00,000 it is 3% of the part above, maker and fabric together, and nothing is rounded away", async () => {
    const t = await world({ stock: 400 })
    // 60 × 700 = 42,000 and 120 m × 660 = 79,200.
    const request = await t.order({}, 60, 700)
    const [{ price }] = (await t.inspection(request.id)).quotes
    expect(price).toMatchObject({ order_value: 121200, bps: null, fee: 5636, gst: 281.8 })
    expect(price.fee + price.gst + price.rounding).toBeCloseTo(price.amount, 6)
    const took = await t.accept(request, { payment_mode: "deposit" })
    const { bill } = await w.jobRow(took.data.job_id)
    expect(Number(bill.total)).toBe(42000 + price.amount)
    // Half now, half later: together the whole bill.
    const due = (await t.billOf(request.id)).due_now.amount
    expect(due).toBe(Math.round((42000 + price.amount) / 2))
  })

  it("a sample: 1,000 and GST on the same bill, and the full order asks again with its own amount", async () => {
    const t = await world()
    const request = await t.ask({ jyt_inspection: true })
    expect((await t.price(request.id)).status).toBe(200)
    expect((await t.inspection(request.id)).quotes[0].price).toMatchObject({ fee: 1000, gst: 50, amount: 1050 })
    const alone = (await t.read(request.id)).estimates[0].sample_price.job.amount
    const took = await t.accept(request, { expected_amount: alone, expected_inspection_amount: 1050 })
    expect(took.status).toBe(201)
    expect((await t.billOf(request.id)).total).toBe(alone + 1050)
    await w.payBill(took.data.bill.id)
    const { production_run_id: runId } = await w.jobRow(took.data.job_id)
    await w.finishJob(t.maker, runId, 1)
    await t.waiting(took.data.job_id)
    const early = await t.act(request.id, "sample-decision", { decision: "approve" })
    expect(early.data.message).toContain("JYT is inspecting the sample")
    expect((await t.report(took.data.job_id)).status).toBe(201)
    expect((await t.check(took.data.job_id, { result: "passed" })).status).toBe(201)

    expect((await t.act(request.id, "sample-decision", { decision: "approve" })).status).toBeLessThan(300)
    const full = (await t.read(request.id)).sample.full_request_id
    const shown = await t.inspection(full)
    expect(shown).toMatchObject({ wanted: false, can_change: true })
    // 60 × 350 = 21,000 and 120 m × 660 = 79,200 → 1,00,200: 5,000 and 3% of 200.
    expect(shown.quotes[0].price).toMatchObject({ order_value: 100200, bps: null, fee: 5006 })
    expect((await t.act(full, "inspection", { wanted: true })).data.inspection.wanted).toBe(true)
  })

  it("off unless asked, and only its own producer can see or switch it", async () => {
    const t = await world()
    const request = await t.order({ jyt_inspection: undefined })
    expect((await t.inspection(request.id)).wanted).toBe(false)
    const other = await w.login("Other Studio")
    await w.makeProducer(other.id)
    const theirs = await t.newDesign("Other shirt", [], other)
    // On the owner's design they are refused as on every design route; on their own the request does not exist.
    for (const [design, status] of [[t.designId, 400], [theirs, 404]]) {
      const url = `/partners/designs/${design}/estimate-requests/${request.id}/inspection`
      expect((await caught(api.get(url, other.headers))).status).toBe(status)
      expect((await caught(api.post(url, { wanted: true }, other.headers))).status).toBe(status)
    }
    expect((await t.inspection(request.id)).wanted).toBe(false)
    // An amount seen before the switch moved is refused.
    expect((await t.act(request.id, "inspection", { wanted: true })).status).toBe(200)
    const stale = await t.accept(request, { expected_inspection_amount: 0 })
    expect(stale.status).toBe(400)
    const both = await Promise.all([t.accept(request), t.accept(request)])
    expect(both.filter((r) => r.status === 201).length).toBeGreaterThanOrEqual(1)
    const jobs = (await w.bills().listPurchaseBillJobs({ design_id: t.designId, inspection_amount: { $gt: 0 } })).filter((j: any) => j.status !== "cancelled")
    expect(jobs).toHaveLength(1)
    const late = await t.act(request.id, "inspection", { wanted: false })
    expect(late.status).toBe(400)
    expect(late.data.message).toContain("can no longer change")
    expect((await t.inspection(request.id)).can_change).toBe(false)
  })

  it("only the last maker's request can have it", async () => {
    const t = await world()
    const first = await t.order()
    const after = await t.send({ purpose: "production", full_quantity: null, after_request_id: first.id }, 10)
    expect(after.status).toBe(400)
    expect((await t.act(first.id, "inspection", { wanted: false })).status).toBe(200)
    const last = await t.ask({ purpose: "production", full_quantity: null, after_request_id: first.id, jyt_inspection: true }, 10)
    expect((await t.act(first.id, "inspection", { wanted: true })).status).toBe(400)
    // The last maker's amount waits for the first maker's price to be accepted, then counts both.
    await t.price(last.id, { unit_price: 200, full_order: undefined })
    expect((await t.inspection(last.id)).quotes[0].price).toBeNull()
    expect((await t.accept(first)).status).toBe(201)
    expect((await t.inspection(last.id)).quotes[0].price).toMatchObject({ order_value: 23200, fee: 1160 })
  })

  it("staff who ask for a producer pass their choice on", async () => {
    const t = await world()
    const url = `/admin/partners/${t.producer.id}/designs/${t.designId}/estimate-requests`
    const sent = await caught(api.post(url, t.askBody({ jyt_inspection: true }), t.admin))
    expect(sent.status).toBe(201)
    expect((await t.inspection(sent.data.estimate_request.id)).wanted).toBe(true)
  })

  it("the maker declines: the inspection goes back on the same credit, once", async () => {
    const t = await world()
    const job = await t.paidOrder()
    const decline = () => caught(api.post(`/partners/production-runs/${job.runId}/decline`, { reason: "capacity" }, t.maker.headers))
    await Promise.all([decline(), decline()])
    const credits = await w.until(
      () => w.bills().listPurchaseBillAdjustments({ bill_id: job.billId, kind: "credit" }),
      (a: any[]) => a.length > 0
    )
    expect((credits as any[]).map((c) => Number(c.amount))).toEqual([9113])
    await decline()
    expect(await w.bills().listPurchaseBillAdjustments({ bill_id: job.billId, kind: "credit" })).toHaveLength(1)
  })

  it("cancelled before the inspection: it goes back; after the report: it stays", async () => {
    const t = await world()
    const early = await t.paidOrder()
    const cancel = (runId: string) => caught(api.post(`/admin/production-runs/${runId}/cancel`, { reason: "Producer stopped" }, t.admin))
    expect((await cancel(early.runId)).status).toBeLessThan(300)
    await cancel(early.runId)
    const back = await w.until(
      () => w.bills().listPurchaseBillAdjustments({ bill_id: early.billId, kind: "credit" }),
      (a: any[]) => a.length > 0
    )
    expect((back as any[]).map((c) => Number(c.amount))).toEqual([9113])

    const late = await t.paidOrder()
    await w.finishJob(t.maker, late.runId, 10)
    await t.waiting(late.jobId)
    expect((await t.report(late.jobId, { ...REPORT, result: "failed" })).status).toBe(201)
    // Failed three times: the maker's work comes back, the inspection does not, and no round costs a second fee.
    for (let round = 1; round <= 3; round++) {
      expect((await t.check(late.jobId, { result: "failed", notes: "Seams open", photos: ["https://files.example/bad.jpg"] })).status).toBe(201)
      if (round === 3) break
      const task = (await w.jobRow(late.jobId)).rework_task_id
      expect(task).toBeTruthy()
      await caught(api.post(`/partners/assigned-tasks/${task}/accept`, {}, t.maker.headers))
      expect((await caught(api.post(`/partners/assigned-tasks/${task}/finish`, {}, t.maker.headers))).status).toBeLessThan(300)
      await t.waiting(late.jobId)
      expect((await t.report(late.jobId, { ...REPORT, result: "failed" })).status).toBe(201)
    }
    const credits = await w.bills().listPurchaseBillAdjustments({ bill_id: late.billId, kind: "credit" })
    expect(credits.map((c: any) => Number(c.amount))).toEqual([8000])
    expect(Number((await w.jobRow(late.jobId)).bill.total)).toBe(9113)
    // The job is over, and what they paid for is still on their bill.
    const bill = (await api.get(`/partners/purchase-bills/${late.billId}`, t.producer.headers)).data.bill
    expect(bill.jobs[0].inspection.reports).toHaveLength(3)
  })

  it("the finished price counts it, exactly as the bill will", async () => {
    const t = await world()
    const request = await t.order()
    const read = (await api.get(`/partners/designs/${t.designId}/finished-price`, t.producer.headers)).data
    const quote = (read.finished_price ?? read).quotes[0]
    expect(quote).toMatchObject({ making: 8000, inspection: 1113, to_pay: 9113 })
    const took = await t.accept(request)
    expect(Number((await w.jobRow(took.data.job_id)).bill.total)).toBe(quote.to_pay)
  })
})
