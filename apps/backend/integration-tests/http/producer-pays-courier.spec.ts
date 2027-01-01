/**
 * The producer pays what the courier really cost: only when they were shown it,
 * once per booking, and never in the way of the pieces or of the maker's pay.
 * India Post here is a stand-in; nothing may reach the real one.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-pays-courier
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { transferCost } from "../../src/lib/courier-booking/book"
import { courierBookingsOf } from "../../src/lib/courier-booking/store"
import { forgetIndiaPostQuotes } from "../../src/lib/india-post/quote"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { makerPayoutHold } from "../../src/modules/inventory_orders/lib/purchase-bill-job"
import { syncInventoryShipmentTracking } from "../../src/workflows/inventory_orders/sync-inventory-shipment-tracking"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { startFakeIndiaPostRelay } from "../helpers/fake-india-post-relay"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { sampleWorld } from "../helpers/sample-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api as any, getContainer)
  type Who = Awaited<ReturnType<typeof world.login>>
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const goods = () => getContainer().resolve(FULLFILLED_ORDERS_MODULE) as any
  const post = (who: Who, path: string, body: any = {}) => caught(api.post(path, body, who.headers))
  const PACKED = { weight_grams: 1500, length: 30, breadth: 20, height: 10 }
  const { weight_grams, ...dimensions_cm } = PACKED
  let relay: Awaited<ReturnType<typeof startFakeIndiaPostRelay>>
  let admin: any
  let n = 0

  const turn = (on: boolean) => {
    if (on) process.env.PRODUCER_PAYS_COURIER = "true"
    else delete process.env.PRODUCER_PAYS_COURIER
  }
  const indiaPost = (on: boolean) => {
    for (const k of Object.keys(process.env)) if (k.startsWith("INDIA_POST_")) delete process.env[k]
    forgetIndiaPostQuotes()
    if (!on) return
    Object.assign(process.env, {
      INDIA_POST_API_URL: relay.url,
      INDIA_POST_API_KEY: relay.key,
      INDIA_POST_API_BOOKING: "1",
      INDIA_POST_CUSTOMER_ID: "1000000001",
      INDIA_POST_CONTRACTS: "SP_INLAND_PARCEL=11111111",
      INDIA_POST_NUMBER_RANGE: "ZZ00000001XIN-ZZ00000100XIN",
    })
  }
  beforeAll(async () => {
    relay = await startFakeIndiaPostRelay()
  })
  afterAll(async () => {
    indiaPost(false)
    await relay.stop()
  })
  beforeEach(() => {
    relay.reset()
    indiaPost(false)
  })
  afterEach(() => turn(false))

  const people = async () => {
    await createAdminUser(getContainer())
    await ensureHouseStoreRegion(getContainer())
    admin = await getAuthHeaders(api)
    const producer = await world.login("Courier Studio")
    const maker = await world.login("Courier Tailor")
    await world.rate(maker.id, "stitching")
    await world.makeProducer(producer.id)
    await world.warehouse(producer.id, "Studio store")
    await world.warehouse(maker.id, "Workshop")
    return { producer, maker }
  }
  const SHOWN = { courier_terms_shown: true }
  /** Six pieces at 800: 4,800 for the work. */
  const job = async (producer: Who, maker: Who, body: any = {}) => {
    const s = await world.startJob(producer, maker, "Courier shirt", body)
    await world.finishJob(maker, s.makerRunId)
    return s
  }
  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    let last: any
    for (let i = 0; i < 100; i++) {
      last = await read()
      if (ok(last)) return last
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error(`never happened: ${JSON.stringify(last)?.slice(0, 500)}`)
  }
  const checkReady = (jobId: string) =>
    until(
      async () => (await bills().listPurchaseBillJobs({ id: jobId }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
  const passed = async (producer: Who, jobId: string) => {
    await checkReady(jobId)
    expect((await post(producer, `/partners/estimate-jobs/${jobId}/quality-check`, { result: "passed" })).status).toBe(201)
  }
  /** Some pieces sent, with a courier JYT booked (never a real one). */
  const box = async (maker: Who, runId: string, quantity: number) => {
    const sent = await post(maker, `/partners/production-runs/${runId}/transfers`, { quantity })
    expect(sent.status).toBe(200)
    const id = sent.data.goods_transfer.transfer_id as string
    const awb = `C${++n}${Date.now()}`
    const row = await goods().createInventoryShipments({ carrier: "delhivery", awb, tracking_number: awb, status: "created" })
    await goods().updateGoodsTransfers({ id, shipment_id: row.id, status: "in_transit", shipped_at: new Date() })
    return id
  }
  const cost = (runId: string, transferId: string, amount: number) =>
    caught(api.post(`/admin/production-runs/${runId}/transfers/${transferId}/courier-cost`, { amount }, admin))
  const bill = async (producer: Who, id: string) => (await api.get(`/partners/purchase-bills/${id}`, producer.headers)).data.bill
  /** One message, as it reached the app and the mailbox. */
  const told = async (who: Who, trigger_type: string, resource_id: string) => {
    const rows = async (where: any) =>
      ((await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ trigger_type, resource_id, ...where }, { take: 50 })) as any[])
    return {
      bells: (await rows({ channel: "feed", receiver_id: who.id })).map((b) => `${b.data.title} ${b.data.description}`).sort(),
      mails: (await rows({ channel: "email", to: who.email })).map((m) => `${m.data.title} ${m.data.rest}`).sort(),
    }
  }
  const pay = async (producer: Who, id: string) => {
    expect((await post(producer, `/partners/purchase-bills/${id}/pay`)).status).toBeLessThan(300)
    await world.payBill(id)
  }
  const designName = async (jobId: string) => {
    const job = await bills().retrievePurchaseBillJob(jobId)
    return (await (getContainer().resolve("design") as any).retrieveDesign(job.design_id)).name as string
  }
  const hold = async (jobId: string) => {
    const j = await bills().retrievePurchaseBillJob(jobId, { relations: ["bill", "bill.payments", "bill.adjustments"] })
    return makerPayoutHold(j, j.bill)
  }

  it("🔴 switch off, or not shown: never billed, whatever staff enter later", async () => {
    const { producer, maker } = await people()
    const off = await job(producer, maker, SHOWN)
    turn(true)
    const silent = await job(producer, maker)
    for (const s of [off, silent]) {
      const before = await bill(producer, s.billId)
      const refused = await cost(s.makerRunId, await box(maker, s.makerRunId, 6), 120)
      expect(refused.status).toBe(400)
      expect(refused.data.message).toMatch(/agreed before/)
      expect((await bill(producer, s.billId)).total).toBe(before.total)
    }
    // The switch goes off again: what was agreed with it on still stands.
    const agreed = await job(producer, maker, SHOWN)
    turn(false)
    expect((await cost(agreed.makerRunId, await box(maker, agreed.makerRunId, 6), 120)).status).toBe(200)
  })

  it("the estimate: the maker's packed parcel at India Post's price, or not known", async () => {
    const { producer, maker } = await people()
    const asked = await world.askEstimate(producer, maker, "Terms shirt")
    const url = `/partners/designs/${asked.designId}/estimate-requests/${asked.requestId}/courier-estimate?response_id=${asked.responseId}`
    const terms = async () => (await api.get(url, producer.headers)).data.courier
    expect(await terms()).toMatchObject({ who_pays: "not_charged", amount: null })
    turn(true)
    indiaPost(true)
    expect(await terms()).toMatchObject({ who_pays: "producer", amount: null, text: expect.stringMatching(/not known yet/) })
    expect(relay.calls).toHaveLength(0)

    const answer = (body: any) => post(maker, `/partners/inquiries/${asked.requestId}/submit`, { verdict: "can_make", unit_price: 800, ...body })
    expect((await answer({ parcel: { weight_grams: 1500 } })).status).toBe(400)
    expect((await answer({ parcel: PACKED })).status).toBe(200)
    // Read back into the maker's own form.
    expect((await api.get(`/partners/inquiries/${asked.requestId}`, maker.headers)).data.response.parcel).toEqual(PACKED)
    // A new price without the parcel keeps it.
    expect((await answer({})).status).toBe(200)
    expect(await terms()).toMatchObject({ amount: 178, days: null, text: expect.stringContaining("₹178") })
    expect(relay.calls.find((c) => c.path.includes("tariff"))!.query).toMatchObject({ weight: "1500" })
    expect((await caught(api.get(url, maker.headers))).status).toBeGreaterThanOrEqual(400)

    // India Post silent: the prices are read, and accepted, all the same.
    forgetIndiaPostQuotes()
    relay.tariff = "hang"
    const at = Date.now()
    expect(await terms()).toMatchObject({ amount: null })
    expect(Date.now() - at).toBeLessThan(6000)
    relay.tariff = "ok"
    forgetIndiaPostQuotes()
    const took = await api.post(
      `/partners/designs/${asked.designId}/estimate-requests/${asked.requestId}/accept`,
      { response_id: asked.responseId, payment_mode: "deposit", ...SHOWN },
      producer.headers
    )
    // Kept with the acceptance; an estimate is never on the bill.
    expect(took.data.bill.total).toBe(4800)
    expect((await bills().listPurchaseBillJobs({ bill_id: took.data.bill.id }))[0]).toMatchObject({ courier_payer: "producer", courier_estimate_paise: 17800 })
  })

  it("JYT inspects the pieces: the estimate goes by way of JYT, and that courier is the producer's too", async () => {
    const { producer, maker } = await people()
    const jyt = await getContainer().resolve(Modules.STOCK_LOCATION).createStockLocations({
      name: "JYT inspection room",
      address: { address_1: "2 Sample Road", city: "Jaipur", country_code: "in", postal_code: "302002", province: "Rajasthan", phone: "9999999998" },
    })
    await api.post("/admin/location-ownership", { stock_location_id: jyt.id, is_core: true }, admin)
    const asked = await world.askEstimate(producer, maker, "Inspected shirt")
    const base = `/partners/designs/${asked.designId}/estimate-requests/${asked.requestId}`
    turn(true)
    indiaPost(true)
    expect((await post(maker, `/partners/inquiries/${asked.requestId}/submit`, { verdict: "can_make", unit_price: 800, parcel: PACKED })).status).toBe(200)
    const terms = async () => (await api.get(`${base}/courier-estimate?response_id=${asked.responseId}`, producer.headers)).data.courier
    expect(await terms()).toMatchObject({ amount: 178, text: expect.not.stringContaining("inspection") })
    expect((await post(producer, `${base}/inspection`, { wanted: true })).status).toBe(200)
    expect(await terms()).toMatchObject({ amount: 356, text: expect.stringContaining("₹356, to JYT for the inspection and then to you") })

    const took = await post(producer, `${base}/accept`, { response_id: asked.responseId, payment_mode: "full", ...SHOWN })
    expect(took.status).toBe(201)
    await world.payBill(took.data.bill.id)
    const [made] = await bills().listPurchaseBillJobs({ bill_id: took.data.bill.id })
    expect(made).toMatchObject({ courier_payer: "producer", courier_estimate_paise: 35600, inspection_location_id: jyt.id })
    await world.finishJob(maker, made.production_run_id)

    const run = await (getContainer().resolve("production_runs") as any).retrieveProductionRun(made.production_run_id)
    expect(await transferCost(getContainer(), run, jyt.id, maker.id)).toEqual({ bearer: "jyt", reason: expect.stringContaining("bills the producer at cost") })
    const before = (await bill(producer, took.data.bill.id)).total
    const parcel = await box(maker, run.id, 6)
    expect((await goods().retrieveGoodsTransfer(parcel)).to_location_id).toBe(jyt.id)
    expect((await cost(run.id, parcel, 120)).status).toBe(200)
    expect((await bill(producer, took.data.bill.id)).total).toBe(before + 120)
  })

  it("a deposit job: the balance grows by it once, and one payment settles both", async () => {
    turn(true)
    const { producer, maker } = await people()
    const s = await job(producer, maker, SHOWN)
    expect((await bills().listPurchaseBillJobs({ id: s.jobId }))[0]).toMatchObject({ courier_payer: "producer", courier_estimate_paise: null })
    const parcel = await box(maker, s.makerRunId, 6)
    // 🔴 Pressed three times at once: billed once.
    const presses = await Promise.all([1, 2, 3].map(() => cost(s.makerRunId, parcel, 120.75)))
    expect(presses.map((p) => p.status)).toEqual([200, 200, 200])
    expect(presses[0].data.courier).toMatchObject({ actual: 120.75, billed: 120 })
    expect(await bill(producer, s.billId)).toMatchObject({ total: 4920, courier_total: 120, status: "deposit_paid", paid: 2400 })
    // Corrected: replaced, never added.
    await cost(s.makerRunId, parcel, 90)
    expect((await bill(producer, s.billId)).total).toBe(4890)
    // Not in the work's price, so not in the commission.
    expect(Number((await bills().retrievePurchaseBillJob(s.jobId)).amount)).toBe(4800)
    // Not paid, and the pieces are counted in all the same.
    expect((await post(producer, `/partners/production-runs/${s.makerRunId}/transfers/${parcel}/receive`)).status).toBe(200)
    await passed(producer, s.jobId)
    expect((await bill(producer, s.billId)).due_now).toMatchObject({ kind: "balance", amount: 2490 })
    await pay(producer, s.billId)
    expect(await bill(producer, s.billId)).toMatchObject({ status: "paid", due_now: null, refund_due: 0 })
  })

  it("already paid in full: a small request of its own, and the maker's pay does not wait", async () => {
    turn(true)
    const { producer, maker } = await people()
    const s = await job(producer, maker, { ...SHOWN, payment_mode: "full" })
    await passed(producer, s.jobId)
    const parcel = await box(maker, s.makerRunId, 6)
    expect((await cost(s.makerRunId, parcel, 120)).status).toBe(200)
    expect(await bill(producer, s.billId)).toMatchObject({ total: 4920, paid: 4800, due_now: { amount: 120 } })
    expect(await hold(s.jobId)).toBeNull()
    await pay(producer, s.billId)
    expect((await bill(producer, s.billId)).status).toBe("paid")
    // The booking is cancelled after it was paid for: owed back, once.
    const url = `/admin/production-runs/${s.makerRunId}/transfers/${parcel}/cancel`
    expect((await caught(api.post(url, { carrier_cancelled: true, reason: "Not picked up" }, admin))).status).toBe(200)
    expect(await bill(producer, s.billId)).toMatchObject({ total: 4800, courier_total: 0, refund_due: 120 })
    await caught(api.post(url, { carrier_cancelled: true }, admin))
    expect(await bill(producer, s.billId)).toMatchObject({ total: 4800, refund_due: 120 })
    expect((await cost(s.makerRunId, parcel, 120)).data.message).toMatch(/cancelled/)
    expect(await hold(s.jobId)).toBeNull()
  })

  it("two bookings are two costs; the maker's own courier is none", async () => {
    turn(true)
    const { producer, maker } = await people()
    const s = await job(producer, maker, SHOWN)
    const a = await box(maker, s.makerRunId, 2)
    const b = await box(maker, s.makerRunId, 2)
    await Promise.all([cost(s.makerRunId, a, 70), cost(s.makerRunId, b, 80)])
    expect(await bill(producer, s.billId)).toMatchObject({ total: 4950, courier_total: 150 })
    const own = await post(maker, `/partners/production-runs/${s.makerRunId}/transfers`, {
      quantity: 2,
      own_courier: { carrier_name: "City Parcel", tracking_number: "CP-9" },
    })
    expect((await cost(s.makerRunId, own.data.goods_transfer.transfer_id, 60)).data.message).toMatch(/own courier/)
    const other = await job(producer, maker, SHOWN)
    expect((await cost(other.makerRunId, a, 70)).status).toBe(404)
    for (const bad of [-1, "x", null]) expect((await cost(s.makerRunId, a, bad as any)).status).toBe(400)
    const asMaker = `/admin/production-runs/${s.makerRunId}/transfers/${a}/courier-cost`
    expect((await caught(api.post(asMaker, { amount: 1 }, maker.headers))).status).toBe(401)
    expect((await bill(producer, s.billId)).total).toBe(4950)
  })

  it("lost on the way: the first courier stays paid, the replacement's is JYT's", async () => {
    turn(true)
    const { producer, maker } = await people()
    const s = await job(producer, maker, SHOWN)
    const parcel = await box(maker, s.makerRunId, 6)
    await cost(s.makerRunId, parcel, 120)
    await post(producer, `/partners/production-runs/${s.makerRunId}/transfers/${parcel}/receive`, { received_quantity: 0 })
    const [loss] = await goods().listTransitLosses({ production_run_id: s.makerRunId })
    expect((await post(producer, `/partners/transit-losses/${loss.id}/choose`, { choice: "replacement" })).status).toBeLessThan(300)
    const again = await until(
      async () => (await bills().listPurchaseBillJobs({ replaces_transit_loss_id: loss.id }))[0],
      (j: any) => !!j?.production_run_id
    )
    await world.finishJob(maker, again.production_run_id, 6)
    const second = await cost(again.production_run_id, await box(maker, again.production_run_id, 6), 130)
    expect(second.data.message).toMatch(/JYT pays this courier/)
    expect((await bill(producer, s.billId)).courier_total).toBe(120)
  })

  it("sent again after a failed check: the maker's own mistake, not the producer's cost", async () => {
    turn(true)
    const { producer, maker } = await people()
    const s = await job(producer, maker, SHOWN)
    const first = await box(maker, s.makerRunId, 3)
    await checkReady(s.jobId)
    const failed = await post(producer, `/partners/estimate-jobs/${s.jobId}/quality-check`, {
      result: "failed",
      notes: "Crooked seam",
      photos: ["https://example.com/seam.jpg"],
    })
    expect(failed.data.check).toMatchObject({ outcome: "rework" })
    const second = await box(maker, s.makerRunId, 3)
    // The one sent before the check is still theirs to pay.
    expect((await cost(s.makerRunId, first, 70)).status).toBe(200)
    expect((await cost(s.makerRunId, second, 70)).data.message).toMatch(/failed check/)
    expect((await bill(producer, s.billId)).courier_total).toBe(70)
  })

  it("an acceptance taken back leaves nothing to bill, and the next one stands on its own", async () => {
    turn(true)
    const { producer, maker } = await people()
    const asked = await world.askEstimate(producer, maker, "Changed mind shirt")
    const url = `/partners/designs/${asked.designId}/estimate-requests/${asked.requestId}`
    const took = await api.post(`${url}/accept`, { response_id: asked.responseId, payment_mode: "full", ...SHOWN }, producer.headers)
    expect(took.data.bill.total).toBe(4800)
    const back = await post(producer, `${url}/withdraw`)
    expect(back.status).toBeLessThan(300)
    const again = await api.post(`${url}/accept`, { response_id: asked.responseId, payment_mode: "full" }, producer.headers)
    expect((await bills().listPurchaseBillJobs({ bill_id: again.data.bill.id }))[0].courier_payer).toBeNull()
  })

  it("India Post, from the maker's press to the producer's bill: approved once, billed once", async () => {
    turn(true)
    indiaPost(true)
    const { producer, maker } = await people()
    const s = await job(producer, maker, SHOWN)
    const url = `/partners/production-runs/${s.makerRunId}/transfers`
    const list = async (who: Who) => (await api.get(url, who.headers)).data
    expect((await list(maker)).preselected_carrier).toEqual({ carrier: "india_post", reason: null })
    indiaPost(false)
    expect((await list(maker)).preselected_carrier).toEqual({ carrier: null, reason: expect.stringMatching(/switched off/) })
    indiaPost(true)

    const send = (quantity: number) => post(maker, url, { quantity, carrier: "india_post", weight_grams, dimensions_cm })
    expect((await post(maker, url, { quantity: 3, carrier: "india_post" })).status).toBe(400)
    // 🔴 Two taps for half the pieces: both halves would fit, one parcel leaves.
    const taps = await Promise.all([send(3), send(3)])
    expect(taps.map((t) => t.status).sort()).toEqual([200, 400])
    const transferId = taps.find((t) => t.status === 200)!.data.goods_transfer.transfer_id as string
    const parcel = async () => (await list(producer)).delivery.parcels.find((p: any) => p.transfer_id === transferId)
    expect(await parcel()).toMatchObject({ state: "not_sent", problem: "waiting_for_courier", can_count_in: false })
    const [transfer] = await goods().listGoodsTransfers({ id: transferId })
    const booking = async () => (await courierBookingsOf(getContainer(), [transfer.shipment_id])).get(transfer.shipment_id)!
    expect(await booking()).toMatchObject({ status: "needs_approval", cost_bearer: "jyt", cost_reason: expect.stringMatching(/bills the producer/) })
    expect(relay.booked).toHaveLength(0)
    expect((await bill(producer, s.billId)).total).toBe(4800)

    // Approved twice at once: one booking, one cost.
    const id = (await booking()).id
    await Promise.all([1, 2].map(() => caught(api.post(`/admin/courier-bookings/${id}/approve`, {}, admin))))
    await until(booking, (b) => b.status === "confirmed")
    expect(relay.count("process-articles")).toBe(1)
    await until(() => bill(producer, s.billId), (b) => b.courier_total > 0)
    expect(await bill(producer, s.billId)).toMatchObject({ total: 4978, courier_total: 178 })
    await caught(api.post(`/admin/courier-bookings/${id}/confirm`, {}, admin))
    expect((await bill(producer, s.billId)).total).toBe(4978)
    // India Post tells us nothing yet: said so. Counting in is what makes it received.
    expect(await parcel()).toMatchObject({ state: "sent", carrier_name: "India Post", tracking_available: false, can_count_in: true })
    expect((await parcel()).tracking_number).toBeTruthy()
    expect((await post(producer, `${url}/${transferId}/receive`)).status).toBe(200)
    expect(await parcel()).toMatchObject({ state: "received" })
  })

  it("a sample: the courier is one line beside its price, and changes nothing the maker gets", async () => {
    turn(true)
    const w = sampleWorld(api as any, getContainer)
    const t = await w.setup()
    const request = await t.ask()
    expect((await t.price(request.id)).status).toBe(200)
    const took = await t.accept(request, { courier_terms_shown: true })
    expect(took.status).toBe(201)
    const s = { billId: took.data.bill.id as string, jobId: took.data.job_id as string }
    const before = await bill(t.producer, s.billId)
    const jobBefore = await w.jobRow(s.jobId)
    expect(jobBefore).toMatchObject({ courier_payer: "producer", maker_amount: expect.anything() })
    await w.payBill(s.billId)
    const runId = (await w.jobRow(s.jobId)).production_run_id as string
    await w.finishJob(t.maker, runId, 1)
    const parcel = await box(t.maker, runId, 1)
    const pressed = await Promise.all([1, 2].map(() => caught(api.post(`/admin/production-runs/${runId}/transfers/${parcel}/courier-cost`, { amount: 90 }, t.admin))))
    expect(pressed.map((p) => p.status)).toEqual([200, 200])
    expect(await bill(t.producer, s.billId)).toMatchObject({ total: before.total + 90, courier_total: 90 })
    // Said once for two presses, in the app and by email; a corrected figure is said again.
    const cost90 = `The courier for ${await designName(s.jobId)} cost ₹90. It is added to your bill.`
    expect(await told(t.producer, "courier_cost_billed", s.billId)).toEqual({ bells: [cost90], mails: [cost90] })
    await cost(runId, parcel, 95)
    await cost(runId, parcel, 0)
    expect((await told(t.producer, "courier_cost_billed", s.billId)).mails).toEqual([cost90, cost90.replace("90", "95")])
    // The parcel itself: the maker types their courier's number in, twice.
    const own = { carrier_name: "Hill Express", tracking_number: "HX-4471" }
    await goods().updateGoodsTransfers({ id: parcel, shipment_id: null })
    for (const _ of [1, 2]) expect((await post(t.maker, `/partners/production-runs/${runId}/transfers/${parcel}/courier`, own)).status).toBe(200)
    const [run] = await (getContainer().resolve("production_runs") as any).listProductionRuns({ id: runId })
    const left = `Your sample of ${await designName(s.jobId)} is on its way with Hill Express, number HX-4471. Count it in when it arrives, then check it.`
    const news = await told(t.producer, "pieces_sent", run.parent_run_id ?? run.id)
    expect(news.mails).toEqual([left])
    expect(news.bells).toContain(left)
    const after = await w.jobRow(s.jobId)
    for (const k of ["amount", "maker_amount", "maker_extra_amount", "pattern_amount", "jyt_fee_amount"]) expect([k, Number(after[k])]).toEqual([k, Number(jobBefore[k])])
  })

  it("JYT's fabric to the maker: all of it on new lines, half on old ones even when corrected", async () => {
    const { producer, maker } = await people()
    await api.put(`/admin/partners/${producer.id}`, { materials_on_account: true, materials_on_account_limit: 50000 }, admin)
    const shelf = await getContainer().resolve(Modules.STOCK_LOCATION).createStockLocations({
      name: `JYT shelf ${Date.now()}`,
      address: { address_1: "3 Shelf Road", city: "Delhi", country_code: "in", postal_code: "110001", province: "Delhi", phone: "9000000112" },
    })
    await api.post("/admin/location-ownership", { stock_location_id: shelf.id, is_core: true }, admin)
    const silk = (await api.post("/admin/inventory-items", { title: "Courier silk", sku: `cs-${Date.now()}` }, admin)).data.inventory_item.id
    await api.post(
      `/admin/inventory-items/${silk}/rawmaterials`,
      { rawMaterialData: { name: "Courier silk", composition: "test", unit_of_measure: "Meter", unit_cost: 100, cost_currency: "inr" } },
      admin
    )
    await (getContainer().resolve(Modules.INVENTORY) as any).createInventoryLevels([
      { inventory_item_id: silk, location_id: shelf.id, stocked_quantity: 50 },
    ])
    const { designId } = await world.askEstimate(producer, maker, "Fabric shirt")
    const attach = async (body: any = {}) => {
      const res = await post(producer, `/partners/designs/${designId}/jyt-materials`, {
        inventory_item_id: silk,
        quantity: 5,
        maker_partner_id: maker.id,
        ...body,
      })
      expect(res.status).toBe(201)
      return (await bills().listPurchaseBillMaterials({ design_id: designId }, { order: { created_at: "DESC" }, take: 1 }))[0]
    }
    const freight = async (id: string, amount: number) => (await api.post(`/admin/purchase-bill-materials/${id}/freight`, { amount }, admin)).data
    const terms = async () => (await api.get(`/partners/designs/${designId}/jyt-materials`, producer.headers)).data.freight

    expect((await terms()).producer_share).toBe(0.5)
    const old = await attach({ freight_terms_shown: true })
    expect(old.freight_producer_share).toBeNull()
    expect(await freight(old.id, 301)).toMatchObject({ freight_amount: 150.5 })
    turn(true)
    expect((await terms()).producer_share).toBe(1)
    // 🔴 Staff correct the old line with the switch on: still half.
    expect(await freight(old.id, 401)).toMatchObject({ freight_amount: 200.5, bill_total: Number(old.amount) + 200 })
    const unseen = await attach()
    expect(await freight(unseen.id, 300)).toMatchObject({ freight_amount: 150 })
    const fresh = await attach({ freight_terms_shown: true })
    const both = await Promise.all([freight(fresh.id, 301), freight(fresh.id, 301)])
    expect(both.map((b) => b.freight_amount)).toEqual([301, 301])
    expect(await bill(producer, fresh.bill_id)).toMatchObject({ total: Number(fresh.amount) + 301, courier_total: 301 })
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const { rows } = await pg.raw(`select total, raw_total from inventory_purchase_bill where id = ?`, [fresh.bill_id])
    expect(Number(rows[0].total)).toBe(Number(rows[0].raw_total.value))

    // By India Post: staff press twice, one parcel; its real price is the freight.
    indiaPost(true)
    const line = await attach({ freight_terms_shown: true })
    expect(line.transfer_id).toBeTruthy()
    const book = () =>
      caught(api.post(`/admin/inventory-transfers/${line.transfer_id}/book-courier`, { carrier: "india_post", weight_grams, dimensions_cm }, admin))
    // Cancelled while it waits for approval: the fabric still goes, by another booking.
    const gone = (await book()).data.shipment_id
    const goneId = (await courierBookingsOf(getContainer(), [gone])).get(gone)!.id
    const cancelIt = () => caught(api.post(`/admin/courier-bookings/${goneId}/cancel`, {}, admin))
    expect((await cancelIt()).status).toBe(200)
    expect((await caught(api.post(`/admin/courier-bookings/${goneId}/approve`, {}, admin))).status).toBe(400)
    const pressed = await Promise.all([book(), book()])
    expect(pressed.map((p) => p.status).sort()).toEqual([200, 400])
    const shipmentId = pressed.find((p) => p.status === 200)!.data.shipment_id
    const booking = async () => (await courierBookingsOf(getContainer(), [shipmentId])).get(shipmentId)!
    expect((await booking()).status).toBe("needs_approval")
    expect((await caught(api.post(`/admin/courier-bookings/${(await booking()).id}/approve`, {}, admin))).status).toBeLessThan(300)
    await until(booking, (b) => b.status === "confirmed")
    await until(() => bill(producer, line.bill_id), (b) => b.courier_total > 0)
    expect(await bill(producer, line.bill_id)).toMatchObject({ total: Number(line.amount) + 178, courier_total: 178 })
    expect(relay.count("process-articles")).toBe(1)
    // The old booking cancelled again touches neither the new one nor its cost.
    await cancelIt()
    expect((await bill(producer, line.bill_id)).courier_total).toBe(178)

    // The maker sees who carries it, without a price, and is told truthfully.
    const incoming = async () =>
      (await api.get("/partners/incoming-materials", maker.headers)).data.incoming_materials.find((m: any) => m.id === line.id)
    const awb = (await booking()).article_number!
    expect((await incoming()).parcel).toMatchObject({ state: "sent", carrier_name: "India Post", tracking_number: awb, tracking_available: false, can_count_in: true })
    expect(JSON.stringify(await incoming())).not.toMatch(/:178[,}]|"[a-z_]*(amount|cost|price|freight|label)[a-z_]*":/)
    const bells = async (trigger_type: string) =>
      (
        (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
          { receiver_id: maker.id, channel: "feed", trigger_type },
          { take: 50 }
        )) as any[]
      ).filter((b) => b.resource_id === line.id)
    expect((await bells("jyt_material_incoming"))[0].data.title).toBe("JYT is preparing fabric for you")
    const sent = await until(() => bells("jyt_material_sent"), (b) => b.length > 0)
    expect(sent).toHaveLength(1)
    const left = `5 m of Courier silk is on its way to you with India Post, number ${awb}. Count it in when it arrives.`
    expect(await told(maker, "jyt_material_sent", line.id)).toEqual({ bells: [left], mails: [left] })
    // The producer: what the fabric's courier cost, once per figure, and never for a line that keeps the old half.
    const freightTold = await told(producer, "courier_cost_billed", line.bill_id)
    expect(freightTold.mails).toEqual(freightTold.bells)
    expect(freightTold.mails).toContain("The courier for Fabric shirt cost ₹178. It is added to your bill.")
    expect(JSON.stringify(freightTold)).not.toMatch(/₹(150|200)/)
    // The day India Post opens tracking, the same page follows it by itself.
    await syncInventoryShipmentTracking(getContainer(), { tracking: { carrier: "india_post", awb, current_status: "Out for delivery" } as any })
    expect((await incoming()).parcel).toMatchObject({ state: "out_for_delivery", tracking_available: true })
    await until(() => bells("jyt_material_out_for_delivery"), (b) => b.length === 1)
  })
})
