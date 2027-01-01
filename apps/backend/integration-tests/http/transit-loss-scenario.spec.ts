/**
 * Founder, 2026-12-28: pieces lost in transit between makers.
 *
 * "Claiming through the courier if the insurance is turned on is a good idea
 * and JYT could absorb the lost cost too if insurance is not present."
 *
 * Maker A stitches 6 tops at ₹800 (₹4,800), maker B embroiders them. A hands
 * the pieces to B; B counts them in. Over HTTP this proves:
 *  - courier, uninsured, 6 shipped, 5 counted → A is paid for 6 (₹4,800); one
 *    transit loss of ₹800 absorbed by JYT; staff alerted; no new bill for the
 *    producer; a retried receipt adds no second loss;
 *  - courier, insured → the loss is an open courier claim; staff close it as
 *    claimed with ₹500 recovered and JYT carries ₹300; a second close is
 *    refused;
 *  - by hand, 6 handed, 5 counted → A is still paid for 6, JYT absorbs the
 *    missing piece (founder, 2026-12-28: a hand-carried shortfall is JYT's too);
 *  - insurance is off by default; the producer switches it on for the job
 *    (outsiders get 404), and then a booking on a carrier that cannot insure is
 *    refused with nothing written; asking for insurance with no courier is
 *    refused;
 *  - courier, A ships 5 of 6 and 5 arrive → A is paid for 5, nothing lost.
 *
 * The courier booking itself is a carrier call no test can make, so the
 * `inventory_shipment` row is written through the module (with the
 * `provider_refs.insured` flag Delhivery B2B stamps) and set on the handover.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/transit-loss-scenario
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { recordTransitLoss } from "../../src/lib/transit-loss"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { runPayableOffer } from "../../src/workflows/production-runs/lib/run-payable"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `tloss-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: `partner-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({
    paid: true,
    status: "success",
    amount: null,
    raw: { udf1: ref },
  })
  const payBill = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({
      bill_id: billId,
      status: "pending",
    })
    expect(rows).toHaveLength(1)
    const out = await processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` },
      { verifyTransaction: payuPaid as any }
    )
    expect(out.completed).toBe(true)
  }

  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, tries = 40): Promise<T> => {
    let v = await read()
    for (let i = 0; i < tries && !ok(v); i++) {
      await new Promise((r) => setTimeout(r, 250))
      v = await read()
    }
    return v
  }

  let admin: any
  beforeAll(async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    admin = await getAuthHeaders(api)
  })

  /**
   * A two-stage job, A has made 6 and is about to hand them over.
   * `courier`: null = by hand; otherwise the shipment's provider_refs.
   */
  const stageJob = async (label: string) => {
    const container = getContainer()
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
    const producer = await login(`${label}-producer`)
    const plans: any = container.resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${producer.id}`,
      slug: `producer-${producer.id.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({
      partner_id: producer.id,
      plan_id: plan.id,
      status: "active",
      current_period_start: new Date(),
    })
    const makerA = await login(`${label}-stitcher`)
    const makerB = await login(`${label}-embroiderer`)
    for (const [id, technique] of [
      [makerA.id, "stitching"],
      [makerB.id, "hand_embroidery"],
    ]) {
      await createCapabilityRateWorkflow(container).run({
        input: {
          partner_id: id,
          technique,
          unit: "piece",
          price_low: 700,
          price_high: 1500,
          setup_fee: 0,
          lead_days: 10,
          source: "partner_quoted",
          status: "confirmed",
        } as any,
      })
    }
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    for (const [pid, name] of [
      [producer.id, "Producer"],
      [makerA.id, "Stitcher"],
      [makerB.id, "Embroiderer"],
    ]) {
      const id = (await adminPost("/admin/stock-locations", { name: `${name} ${pid.slice(-6)}` })).stock_location.id
      await link.create([{ [PARTNER_MODULE]: { partner_id: pid }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
    }

    const designId = (
      await api.post(
        "/partners/designs",
        { name: `Marlo top ${label}`, description: "two stages", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string
    const ask = async (body: any) =>
      (await api.post(`/partners/designs/${designId}/estimate-requests`, body, producer.headers)).data.estimate_request
    const r1 = await ask({ maker_ids: [makerA.id], facets: { technique: "stitching", quantity: 6 } })
    const r2 = await ask({ maker_ids: [makerB.id], facets: { technique: "hand_embroidery", quantity: 6 }, after_request_id: r1.id })
    await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 800 }, makerA.headers)
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1500 }, makerB.headers)
    const accept = async (req: any) =>
      (
        await api.post(
          `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
          { response_id: req.estimates[0].response_id, payment_mode: "full" },
          producer.headers
        )
      ).data
    const a1 = await accept(r1)
    await payBill(a1.bill.id)
    const a2 = await accept(r2)
    await payBill(a2.bill.id)

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const [jobA] = await bills.listPurchaseBillJobs({ bill_id: a1.bill.id })
    const [jobB] = await bills.listPurchaseBillJobs({ bill_id: a2.bill.id })
    const runAId = jobA.production_run_id as string
    const runBId = jobB.production_run_id as string

    await api.post(`/partners/production-runs/${runAId}/accept`, {}, makerA.headers)
    await api.post(`/partners/production-runs/${runAId}/start`, {}, makerA.headers)
    await api.post(`/partners/production-runs/${runAId}/finish`, {}, makerA.headers)
    const done = await api.post(`/partners/production-runs/${runAId}/complete`, { produced_quantity: 6 }, makerA.headers)
    expect(done.data.production_run.status).toBe("completed")
    const runA = await runs.retrieveProductionRun(runAId)
    // The producer pays 6 × ₹800 = ₹4,800; the maker's share after JYT's 15%
    // is ₹4,080 (₹680 a piece), which is what the run carries.
    expect(Number(jobA.amount)).toBe(4800)
    expect(Number(runA.partner_cost_estimate) * (runA.cost_type === "per_unit" ? 6 : 1)).toBe(4080)

    const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)

    const handOver = async (opts: { quantity?: number; courier: Record<string, any> | null }) => {
      const sent = await fail(
        api.post(
          `/partners/production-runs/${runAId}/stage/handover`,
          { notes: "6 tops", ...(opts.quantity ? { quantity: opts.quantity } : {}) },
          makerA.headers
        )
      )
      expect(sent.status).toBe(201)
      const transferId = sent.data.handover.transfer_id as string
      if (opts.courier) {
        // No test can book a real courier: write the shipment row the booking
        // would have written, then point the handover at it.
        const shipment = await transfers.createInventoryShipments({
          carrier: "delhivery_b2b",
          awb: `9${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`,
          status: "in_transit",
          provider_refs: opts.courier,
          metadata: { context: "goods_transfer", goods_transfer_id: transferId },
        })
        await transfers.updateGoodsTransfers({ id: transferId, shipment_id: shipment.id, status: "in_transit" })
      }
      return transferId
    }

    const receive = (transferId: string, received_quantity: number) =>
      fail(
        api.post(`/partners/production-runs/${runBId}/stage/receive`, { transfer_id: transferId, received_quantity }, makerB.headers)
      )

    const settle = () =>
      until(
        async () => (await bills.listPurchaseBillJobs({ id: jobA.id }))[0],
        (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
      )

    return { producer, makerA, makerB, runAId, runBId, handOver, receive, runs, transfers, bills, settle }
  }

  const lossesFor = async (transfers: any, transferId: string) => transfers.listTransitLosses({ goods_transfer_id: transferId })

  const adminAlerts = async (title: RegExp) => {
    const notifications: any = getContainer().resolve(Modules.NOTIFICATION)
    const rows: any[] = await notifications.listNotifications({ template: "admin-ui" }, { take: 500, order: { created_at: "DESC" } })
    return rows.filter((n) => title.test(String(n?.data?.title ?? "")))
  }

  it("courier, uninsured: 6 shipped, 5 counted — A is paid for 6 (₹4,080), JYT absorbs the ₹800 piece, nobody else is charged", async () => {
    const job = await stageJob("uninsured")
    const billsBefore = (await job.bills.listPurchaseBills({}, { take: 1000 })).length
    const alertsBefore = (await adminAlerts(/JYT absorbs the loss/)).length

    const transferId = await job.handOver({ courier: { lrnum: "123456789" } })
    const got = await job.receive(transferId, 5)
    expect(got.status).toBe(200)
    expect(got.data.received).toMatchObject({ status: "delivered", received_quantity: 5, shortfall: 1 })

    const runA = await job.runs.retrieveProductionRun(job.runAId)
    expect(runA.arrived_quantity).toBe(5)
    expect(runA.handed_over_quantity).toBe(6)
    const offer = runPayableOffer(runA)
    expect(offer).toMatchObject({ quantity: 6, quantity_basis: "handed_over", payable: true })
    expect(offer.amount).toBe(4080)

    const losses = await lossesFor(job.transfers, transferId)
    expect(losses).toHaveLength(1)
    expect(losses[0]).toMatchObject({
      production_run_id: job.runAId,
      partner_id: job.makerA.id,
      carrier: "delhivery_b2b",
      insured: false,
      shipped_quantity: 6,
      received_quantity: 5,
      pieces_lost: 1,
      status: "absorbed_by_jyt",
    })
    expect(Number(losses[0].unit_value)).toBe(800)
    expect(Number(losses[0].amount)).toBe(800)
    expect(Number(losses[0].absorbed_by_jyt_amount)).toBe(800)
    expect(losses[0].resolved_at).toBeTruthy()
    expect((await adminAlerts(/JYT absorbs the loss/)).length).toBe(alertsBefore + 1)

    // Nobody is billed for the lost piece.
    expect((await job.bills.listPurchaseBills({}, { take: 1000 })).length).toBe(billsBefore)

    // A retried receipt is refused and opens no second loss; recording again is a no-op.
    expect((await job.receive(transferId, 5)).status).toBe(400)
    const [transfer] = await job.transfers.listGoodsTransfers({ id: transferId })
    const again = await recordTransitLoss(getContainer(), runA, transfer, 5)
    expect(again.id).toBe(losses[0].id)
    expect(await lossesFor(job.transfers, transferId)).toHaveLength(1)

    // Staff see it in the list.
    const listed = await api.get(`/admin/transit-losses?production_run_id=${job.runAId}`, admin)
    expect(listed.data.count).toBe(1)
    expect(listed.data.transit_losses[0].id).toBe(losses[0].id)
    // An uninsured loss is not a claim: there is nothing to resolve.
    const close = await fail(api.post(`/admin/transit-losses/${losses[0].id}/resolve`, { outcome: "rejected" }, admin))
    expect(close.status).toBe(400)

    await job.settle()
  })

  it("courier, insured: the loss is a courier claim; claimed with ₹500 back, JYT carries ₹300; closing twice is refused", async () => {
    const job = await stageJob("insured")
    const alertsBefore = (await adminAlerts(/file a claim/)).length
    const transferId = await job.handOver({ courier: { lrnum: "223456789", insured: true } })
    expect((await job.receive(transferId, 5)).status).toBe(200)

    const runA = await job.runs.retrieveProductionRun(job.runAId)
    expect(runPayableOffer(runA)).toMatchObject({ quantity: 6, amount: 4080, quantity_basis: "handed_over" })

    const [loss] = await lossesFor(job.transfers, transferId)
    expect(loss).toMatchObject({ insured: true, pieces_lost: 1, status: "claim_open", absorbed_by_jyt_amount: null })
    expect(Number(loss.amount)).toBe(800)
    expect((await adminAlerts(/file a claim/)).length).toBe(alertsBefore + 1)

    const open = await api.get(`/admin/transit-losses?status=claim_open&production_run_id=${job.runAId}`, admin)
    expect(open.data.count).toBe(1)

    // More back than was lost is refused.
    const tooMuch = await fail(
      api.post(`/admin/transit-losses/${loss.id}/resolve`, { outcome: "claimed", recovered_amount: 900 }, admin)
    )
    expect(tooMuch.status).toBe(400)

    const closed = await api.post(
      `/admin/transit-losses/${loss.id}/resolve`,
      { outcome: "claimed", recovered_amount: 500, note: "Delhivery paid ₹500" },
      admin
    )
    expect(closed.data.transit_loss).toMatchObject({ status: "claimed", resolution_note: "Delhivery paid ₹500" })
    expect(Number(closed.data.transit_loss.recovered_amount)).toBe(500)
    expect(Number(closed.data.transit_loss.absorbed_by_jyt_amount)).toBe(300)

    const twice = await fail(api.post(`/admin/transit-losses/${loss.id}/resolve`, { outcome: "rejected" }, admin))
    expect(twice.status).toBe(400)
    const [after] = await lossesFor(job.transfers, transferId)
    expect(after.status).toBe("claimed")

    await job.settle()
  })

  it("by hand, 6 handed, 5 counted: A is still paid for 6, JYT absorbs the missing piece", async () => {
    const job = await stageJob("byhand")
    const transferId = await job.handOver({ courier: null })
    expect((await job.receive(transferId, 5)).status).toBe(200)
    const runA = await job.runs.retrieveProductionRun(job.runAId)
    expect(runA.handed_over_quantity).toBe(6)
    expect(runA.arrived_quantity).toBe(5)
    const offer = runPayableOffer(runA)
    expect(offer).toMatchObject({ quantity: 6, quantity_basis: "handed_over" })
    expect(offer.amount).toBe(4080)
    const losses = await lossesFor(job.transfers, transferId)
    expect(losses).toHaveLength(1)
    expect(losses[0]).toMatchObject({ carrier: null, awb: null, insured: false, pieces_lost: 1, status: "absorbed_by_jyt" })
    expect(Number(losses[0].absorbed_by_jyt_amount)).toBe(800)
    await job.settle()
  })

  it("insurance is off by default; the producer may ask for it, and then only an insurable courier can carry the pieces", async () => {
    const job = await stageJob("insureopt")
    const url = `/partners/production-runs/${job.runAId}/transit-insurance`
    expect((await api.get(url, job.producer.headers)).data).toMatchObject({ insure_in_transit: false })
    // Only the producer who owns the job decides.
    expect((await fail(api.post(url, { insure_in_transit: true }, job.makerA.headers))).status).toBe(404)
    const on = await api.post(url, { insure_in_transit: true }, job.producer.headers)
    expect(on.data).toMatchObject({ insure_in_transit: true, changed: true })
    expect((await job.runs.retrieveProductionRun(job.runAId)).insure_in_transit).toBe(true)

    const draftsBefore = (await job.transfers.listGoodsTransfers({ production_run_id: job.runAId })).length
    // A carrier that cannot insure is refused, not booked uninsured.
    const shiprocket = await fail(
      api.post(`/partners/production-runs/${job.runAId}/stage/handover`, { carrier: "shiprocket" }, job.makerA.headers)
    )
    expect(shiprocket.status).toBe(400)
    expect(shiprocket.data.message).toMatch(/only Delhivery/)
    // Asking for insurance with no courier is refused too.
    const byHandInsured = await fail(
      api.post(`/partners/production-runs/${job.runAId}/stage/handover`, { insurance: true }, job.makerA.headers)
    )
    expect(byHandInsured.status).toBe(400)
    expect(byHandInsured.data.message).toMatch(/needs a courier booking/)
    // Nothing was written by either refusal.
    expect((await job.transfers.listGoodsTransfers({ production_run_id: job.runAId })).length).toBe(draftsBefore)

    // The producer can switch it off again; then any carrier may book.
    const off = await api.post(url, { insure_in_transit: false }, job.producer.headers)
    expect(off.data).toMatchObject({ insure_in_transit: false, changed: true })
    // By hand is always allowed (a loss is JYT's).
    const transferId = await job.handOver({ courier: null })
    expect((await job.receive(transferId, 6)).status).toBe(200)
    await job.settle()
  })

  it("courier, A ships 5 of the 6 made and 5 arrive: A is paid for 5, nothing is lost", async () => {
    const job = await stageJob("shipfive")
    const transferId = await job.handOver({ quantity: 5, courier: { lrnum: "323456789" } })
    expect((await job.receive(transferId, 5)).status).toBe(200)
    const runA = await job.runs.retrieveProductionRun(job.runAId)
    expect(runA.handed_over_quantity).toBe(5)
    const offer = runPayableOffer(runA)
    expect(offer).toMatchObject({ quantity: 5, quantity_basis: "handed_over" })
    expect(offer.amount).toBe(3400)
    expect(await lossesFor(job.transfers, transferId)).toHaveLength(0)
    await job.settle()
  })

  it("a count-in can never be more than the box carried, or more than the run made (#3103 round 2)", async () => {
    const job = await stageJob("overcount")
    const first = await job.handOver({ courier: null })
    // 40 typed for a box of 6 is refused, not recorded as 6.
    const forty = await job.receive(first, 40)
    expect(forty.status).toBe(400)
    expect(forty.data.message).toMatch(/carried 6/)
    expect((await job.receive(first, 6)).status).toBe(200)

    // A second transfer of the same 6 pieces cannot be counted in again.
    const again = await fail(
      api.post(`/partners/production-runs/${job.runAId}/stage/handover`, { notes: "same 6 again" }, job.makerA.headers)
    )
    if (again.status === 201) {
      const twice = await job.receive(again.data.handover.transfer_id, 6)
      expect(twice.status).toBe(400)
      expect(twice.data.message).toMatch(/made 6/)
    } else {
      // Refused at the handover already: either way 12 can never be recorded.
      expect(again.status).toBeGreaterThanOrEqual(400)
    }
    const runA = await job.runs.retrieveProductionRun(job.runAId)
    expect(runA.arrived_quantity).toBe(6)
    expect(runA.handed_over_quantity).toBe(6)
    await job.settle()
  })
})
