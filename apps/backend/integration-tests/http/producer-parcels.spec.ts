/**
 * A maker's finished pieces on their way to the producer: the address filled
 * in by default, where the parcel is, a maker's own courier, and a sample that
 * cannot be passed or approved before it was counted in.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-parcels
 */
import { Modules } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { syncInventoryShipmentTracking } from "../../src/workflows/inventory_orders/sync-inventory-shipment-tracking"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api as any, getContainer)
  type Who = Awaited<ReturnType<typeof world.login>>
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const runs = () => getContainer().resolve("production_runs") as any
  const goods = () => getContainer().resolve(FULLFILLED_ORDERS_MODULE) as any
  const post = (who: Who, path: string, body: any = {}) => caught(api.post(path, body, who.headers))
  const told = async (to: string, trigger: string) =>
    (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(
      { receiver_id: to, channel: "feed", trigger_type: trigger },
      { take: 20 }
    )) as any[]
  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (ok(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }

  const people = async (stores = 1) => {
    await createAdminUser(getContainer())
    await ensureHouseStoreRegion(getContainer())
    const producer = await world.login("Parcel Studio")
    const maker = await world.login("Parcel Tailor")
    await world.rate(maker.id, "stitching")
    await world.makeProducer(producer.id)
    const homes: string[] = []
    for (let i = 0; i < stores; i++) homes.push(await world.warehouse(producer.id, `Store ${i + 1}`))
    await world.warehouse(maker.id, "Workshop")
    return { producer, maker, homes }
  }

  /** A sample of two, paid for and made. */
  const sample = async (producer: Who, maker: Who) => {
    const designId = (
      await api.post(
        "/partners/designs",
        { name: "Parcel shirt", description: "A shirt", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string
    const request = (
      await api.post(
        `/partners/designs/${designId}/estimate-requests`,
        { maker_ids: [maker.id], facets: { technique: "stitching", quantity: 2 }, purpose: "sample", full_quantity: 60 },
        producer.headers
      )
    ).data.estimate_request
    await api.post(
      `/partners/inquiries/${request.id}/submit`,
      { verdict: "can_make", unit_price: 1000, full_order: { unit_price: 400, lead_time_days: 15 } },
      maker.headers
    )
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
      { response_id: request.estimates[0].response_id, payment_mode: "full" },
      producer.headers
    )
    await world.payBill(took.data.bill.id)
    const [job] = await bills().listPurchaseBillJobs({ bill_id: took.data.bill.id })
    const runId = job.production_run_id as string
    await world.finishJob(maker, runId, 2)
    const checked = await until(
      async () => (await bills().listPurchaseBillJobs({ id: job.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
    return { designId, requestId: request.id as string, jobId: job.id as string, runId, taskId: checked.quality_check_task_id as string }
  }
  const request = async (producer: Who, designId: string) =>
    (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data.estimate_requests[0]
  const pass = (who: Who, jobId: string) => post(who, `/partners/estimate-jobs/${jobId}/quality-check`, { result: "passed" })
  const decide = (who: Who, s: any, decision: string) =>
    post(who, `/partners/designs/${s.designId}/estimate-requests/${s.requestId}/sample-decision`, { decision })
  const push = (awb: string, current_status: string, over: any = {}) =>
    syncInventoryShipmentTracking(getContainer(), { tracking: { carrier: "delhivery", awb, current_status, ...over } as any })

  /** As a booking leaves it: the courier has the box. */
  const booked = async (transferId: string, awb: string) => {
    const row = await goods().createInventoryShipments({ carrier: "delhivery", awb, tracking_number: awb, status: "created", label_url: "https://labels.example/secret" })
    await goods().updateGoodsTransfers({ id: transferId, shipment_id: row.id, status: "in_transit", shipped_at: new Date() })
    return row.id as string
  }

  it("a sample cannot be checked, finished or approved before it is counted in", async () => {
    const { producer, maker, homes } = await people()
    const s = await sample(producer, maker)

    // Their only warehouse was filled in, and they may still change it.
    expect(await runs().retrieveProductionRun(s.runId)).toMatchObject({ send_to_location_id: homes[0], send_to_set_by: "default" })
    expect((await api.get(`/partners/production-runs/${s.runId}/send-to`, producer.headers)).data).toMatchObject({ set_by: "producer", by_default: true })

    // 🔴 Every door: the check, a problem report, the task, the approval.
    expect((await pass(producer, s.jobId)).data.message).toMatch(/has not reached you/)
    const report = await post(producer, `/partners/estimate-jobs/${s.jobId}/quality-check`, { result: "failed", outcome: "rework", notes: "Crooked" })
    expect(report.status).toBe(400)
    expect(report.data.message).toMatch(/has not reached you/)
    await post(producer, `/partners/assigned-tasks/${s.taskId}/accept`)
    expect((await post(producer, `/partners/assigned-tasks/${s.taskId}/finish`)).status).toBe(400)
    expect((await (getContainer().resolve(TASKS_MODULE) as any).retrieveTask(s.taskId)).status).not.toBe("completed")
    expect((await decide(producer, s, "approve")).status).toBe(400)
    expect((await bills().listPurchaseBillJobs({ id: s.jobId }))[0].quality_checked_at).toBeNull()

    const sent = await post(maker, `/partners/production-runs/${s.runId}/transfers`, { quantity: 2 })
    expect(sent.status).toBe(200)
    const transferId = sent.data.goods_transfer.transfer_id
    expect((await pass(producer, s.jobId)).status).toBe(400)
    // A parcel is there to count, so there is no way round it.
    expect((await post(producer, `/partners/production-runs/${s.runId}/count-in`)).data.message).toMatch(/already sent/)
    expect((await post(maker, `/partners/production-runs/${s.runId}/count-in`)).status).toBe(404)

    expect((await post(producer, `/partners/production-runs/${s.runId}/transfers/${transferId}/receive`)).status).toBe(200)
    expect((await pass(producer, s.jobId)).status).toBe(201)
    expect((await request(producer, s.designId)).sample).toMatchObject({ can_decide: true, can_stop: true, blocked: null })
    expect((await decide(producer, s, "approve")).status).toBe(201)
  })

  it("handed over in person, or made before parcels were asked for: counted in once without one", async () => {
    const { producer, maker } = await people(0)
    const s = await sample(producer, maker)
    expect((await request(producer, s.designId)).estimates[0].job.delivery).toMatchObject({
      state: "not_sent",
      can_count_in_by_hand: true,
      delivery_place: { set: false, reason: "no_warehouse" },
    })
    const url = `/partners/production-runs/${s.runId}/count-in`
    expect((await post(producer, url, { quantity: 3 })).status).toBe(400)
    expect((await post(producer, url, { quantity: -1 })).status).toBe(400)
    // 🔴 Two presses at once: one count.
    const both = await Promise.all([post(producer, url), post(producer, url)])
    expect(both.map((b) => b.status)).toEqual([200, 200])
    expect(both.map((b) => b.data.receipt.already_received).sort()).toEqual([false, true])
    expect(await goods().listGoodsTransfers({ production_run_id: s.runId, status: "delivered" })).toHaveLength(1)
    expect((await pass(producer, s.jobId)).status).toBe(201)
  })

  it("JYT may decide without the parcel, and must say why", async () => {
    const { producer, maker } = await people()
    const s = await sample(producer, maker)
    const admin = await getAuthHeaders(api)
    const url = `/admin/estimate-jobs/${s.jobId}/quality-check`
    const bare = await caught(api.post(url, { result: "passed" }, admin))
    expect(bare.status).toBe(400)
    expect(bare.data.message).toMatch(/say why/)
    const said = await caught(api.post(url, { result: "passed", notes: "Seen on a video call" }, admin))
    expect(said.status).toBeLessThan(300)
    expect((await request(producer, s.designId)).sample).toMatchObject({ can_decide: true, can_stop: true })
    expect((await decide(producer, s, "approve")).status).toBe(201)
  })

  it("lost on the way: choose first; credit lets the balance move but never the full order", async () => {
    const { producer, maker } = await people()
    const s = await sample(producer, maker)
    const sent = await post(maker, `/partners/production-runs/${s.runId}/transfers`, { quantity: 2 })
    const lost = await post(producer, `/partners/production-runs/${s.runId}/transfers/${sent.data.goods_transfer.transfer_id}/receive`, { received_quantity: 0 })
    expect(lost.status).toBe(200)
    expect((await request(producer, s.designId)).estimates[0].job.delivery.state).toBe("lost")
    expect((await pass(producer, s.jobId)).data.message).toMatch(/credit or a replacement/)
    // Not a second chance to say it came.
    expect((await post(producer, `/partners/production-runs/${s.runId}/count-in`)).status).toBe(400)
    const [loss] = await goods().listTransitLosses({ production_run_id: s.runId })
    expect((await post(producer, `/partners/transit-losses/${loss.id}/choose`, { choice: "credit" })).status).toBeLessThan(300)
    expect((await pass(producer, s.jobId)).status).toBe(201)
    expect((await decide(producer, s, "approve")).data.message).toMatch(/no sample to approve/)
    expect((await request(producer, s.designId)).sample).toMatchObject({ can_decide: false, can_stop: true })
    expect((await decide(producer, s, "stop")).status).toBe(201)
  })

  it("the parcel reads the same on the design and the run page, and follows the courier", async () => {
    const { producer, maker } = await people()
    const s = await sample(producer, maker)
    const sent = await post(maker, `/partners/production-runs/${s.runId}/transfers`, { quantity: 2 })
    const transferId = sent.data.goods_transfer.transfer_id
    const awb = `T${Date.now()}`
    const shipmentId = await booked(transferId, awb)

    const both = async () => {
      const design = (await request(producer, s.designId)).estimates[0].job.delivery
      const run = (await api.get(`/partners/production-runs/${s.runId}/transfers`, producer.headers)).data
      expect(run.delivery).toEqual(design)
      expect(run.goods_transfers[0].parcel).toEqual(design.parcels[0])
      return design
    }
    expect(await both()).toMatchObject({
      state: "sent",
      can_count_in: true,
      parcels: [{ carrier_name: "Delhivery", tracking_number: awb, quantity: 2, expected_at: null, to: "you" }],
    })
    expect(JSON.stringify(await both())).not.toMatch(/labels\.example|Workshop/)

    await push(awb, "Out for Delivery", { estimated_delivery: "2030-02-01" })
    expect(await both()).toMatchObject({ state: "out_for_delivery", parcels: [{ expected_at: "2030-02-01T00:00:00.000Z" }] })
    // 🔴 The same "delivered" twice, beside a late scan: delivered once, never back on the road.
    const pushes = await Promise.all([push(awb, "Delivered"), push(awb, "Delivered"), push(awb, "In Transit")])
    expect(pushes.filter((p) => p.shipment_status_changed && p.shipment_status === "delivered")).toHaveLength(1)
    const [row] = await goods().listInventoryShipments({ id: shipmentId })
    expect(row.status).toBe("delivered")
    expect(row.delivered_at).toBeTruthy()
    expect(await both()).toMatchObject({ state: "delivered_not_counted", can_count_in: true })
    // The courier's word is not a count.
    expect((await pass(producer, s.jobId)).status).toBe(400)
    await until(() => told(producer.id, "pieces_delivered"), (n) => n.length === 1)
    expect(await told(producer.id, "pieces_out_for_delivery")).toHaveLength(1)
    expect(await told(producer.id, "pieces_sent")).toHaveLength(1)

    // The maker sees it, and is never asked to count it in.
    expect((await api.get(`/partners/production-runs/${s.runId}/transfers`, maker.headers)).data.delivery.can_count_in).toBe(false)
  })

  it("the maker's own courier: typed, corrected, https only, and closed once counted in", async () => {
    const { producer, maker } = await people(2)
    const outsider = await world.login("Parcel Stranger")
    const s = await sample(producer, maker)
    // Two warehouses: nobody guesses.
    const run = await runs().retrieveProductionRun(s.runId)
    expect(run.send_to_kind ?? null).toBeNull()
    expect((await request(producer, s.designId)).estimates[0].job.delivery.delivery_place).toEqual({ set: false, by_default: false, reason: "several_warehouses" })
    const mine = (await api.get(`/partners/production-runs/${s.runId}/send-to`, producer.headers)).data.your_location_ids
    expect((await post(producer, `/partners/production-runs/${s.runId}/send-to`, { location_id: mine[1] })).data).toMatchObject({ by_default: false })

    const own = { carrier_name: "City Parcel", tracking_number: "CP-100", tracking_link: "https://track.example/CP-100" }
    const url = `/partners/production-runs/${s.runId}/transfers`
    expect((await post(maker, url, { quantity: 2, own_courier: { ...own, tracking_link: "http://track.example" } })).status).toBe(400)
    expect((await post(maker, url, { quantity: 2, own_courier: { ...own, tracking_number: "<script>" } })).status).toBe(400)
    expect((await post(maker, url, { quantity: 2, own_courier: own, carrier: "delhivery" })).status).toBe(400)
    expect(await goods().listGoodsTransfers({ production_run_id: s.runId, status: ["draft", "in_transit"] })).toHaveLength(0)

    const sent = await post(maker, url, { quantity: 2, own_courier: own })
    expect(sent.status).toBe(200)
    const transferId = sent.data.goods_transfer.transfer_id
    const courier = `${url}/${transferId}/courier`
    expect((await request(producer, s.designId)).estimates[0].job.delivery).toMatchObject({
      state: "sent",
      parcels: [{ own_courier: true, carrier_name: "City Parcel", tracking_number: "CP-100", tracking_link: own.tracking_link }],
    })
    // 🔴 A courier update for the same number never touches it: it is not ours to follow.
    expect((await push("CP-100", "Delivered")).matched).toBe(false)

    for (const who of [producer, outsider]) expect((await post(who, courier, own)).status).toBe(404)
    expect((await post(maker, courier, { ...own, tracking_link: "javascript:alert(1)" })).status).toBe(400)
    const fixed = await post(maker, courier, { carrier_name: "City Parcel", tracking_number: "CP-200" })
    expect(fixed.data.parcel).toMatchObject({ tracking_number: "CP-200", tracking_link: null })
    expect(await goods().listInventoryShipments({ carrier: "City Parcel" })).toHaveLength(1)

    // 🔴 Counted in while the maker is still editing: whichever comes first, it ends counted in.
    const receive = `${url}/${transferId}/receive`
    const race = await Promise.all([post(producer, receive), post(maker, courier, { ...own, tracking_number: "CP-300" })])
    expect(race[0].status).toBe(200)
    expect([200, 400]).toContain(race[1].status)
    const [t] = await goods().listGoodsTransfers({ id: transferId })
    expect(t.status).toBe("delivered")
    expect((await post(maker, courier, own)).data.message).toMatch(/already counted in/)
  })

  it("a parcel JYT booked keeps its courier, and a full order is checked as before", async () => {
    const { producer, maker } = await people()
    const s = await sample(producer, maker)
    const sent = await post(maker, `/partners/production-runs/${s.runId}/transfers`, { quantity: 2 })
    const transferId = sent.data.goods_transfer.transfer_id
    await booked(transferId, `B${Date.now()}`)
    const refused = await post(maker, `/partners/production-runs/${s.runId}/transfers/${transferId}/courier`, { carrier_name: "City Parcel", tracking_number: "CP-1" })
    expect(refused.data.message).toMatch(/booked through JYT/)

    const full = await world.startJob(producer, maker, "Full order shirt")
    await world.finishJob(maker, full.makerRunId)
    await until(
      async () => (await bills().listPurchaseBillJobs({ id: full.jobId }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
    expect((await pass(producer, full.jobId)).status).toBe(201)
    // Only a sample may be counted in without a parcel.
    expect((await post(producer, `/partners/production-runs/${full.makerRunId}/count-in`)).status).toBe(400)
  })

  it("a place JYT set is never replaced by the default", async () => {
    const { producer, maker, homes } = await people()
    const s = await sample(producer, maker)
    const admin = await getAuthHeaders(api)
    const elsewhere = await world.warehouse(maker.id, "JYT chose this")
    expect((await caught(api.post(`/admin/production-runs/${s.runId}/send-to`, { kind: "location", location_id: elsewhere }, admin))).status).toBe(200)
    expect((await post(producer, `/partners/production-runs/${s.runId}/send-to`, { location_id: homes[0] })).status).toBe(400)
    expect(await runs().retrieveProductionRun(s.runId)).toMatchObject({ send_to_location_id: elsewhere, send_to_set_by: "jyt" })
    expect((await post(producer, `/partners/production-runs/${s.runId}/count-in`)).data.message).toMatch(/JYT set where/)
  })
})
