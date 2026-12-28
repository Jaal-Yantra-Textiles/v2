/**
 * Shared fixture for the transit-loss choice specs (founder 2026-12-28):
 * a producer, a stitcher (A) and an embroiderer (B) on a two-stage job of 6
 * tops at ₹800 a piece; A has finished and can hand the pieces to B.
 * Mirrors `transit-loss-scenario.spec.ts`.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"

export const makeTransitLossFixture = (api: any, getContainer: () => any, admin: () => any) => {
  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `tlc-${unique}@jyt.test`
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

  const pendingPayments = async (billId: string) =>
    (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: billId, status: "pending" })

  const payBill = async (billId: string) => {
    const rows = await pendingPayments(billId)
    expect(rows).toHaveLength(1)
    const out = await processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` },
      { verifyTransaction: payuPaid as any }
    )
    expect(out.completed).toBe(true)
  }

  const makeProducer = async (label: string) => {
    const producer = await login(`${label}-producer`)
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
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
    return producer
  }

  const makeMaker = async (label: string, technique: string) => {
    const maker = await login(label)
    await createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: maker.id,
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
    const id = (await api.post("/admin/stock-locations", { name: `${label} ${maker.id.slice(-6)}` }, admin())).data.stock_location.id
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    await link.create([{ [PARTNER_MODULE]: { partner_id: maker.id }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
    return maker
  }

  const newDesign = async (producer: any, label: string) =>
    (
      await api.post(
        "/partners/designs",
        { name: `Top ${label} ${Math.random().toString(36).slice(2, 6)}`, description: "x", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string

  /** Ask one maker for `quantity` pieces at `unit_price`; returns the request with its estimate. */
  const askAndQuote = async (producer: any, maker: any, designId: string, opts: { quantity: number; unit_price: number; technique?: string; after_request_id?: string }) => {
    const req = (
      await api.post(
        `/partners/designs/${designId}/estimate-requests`,
        {
          maker_ids: [maker.id],
          facets: { technique: opts.technique ?? "stitching", quantity: opts.quantity },
          ...(opts.after_request_id ? { after_request_id: opts.after_request_id } : {}),
        },
        producer.headers
      )
    ).data.estimate_request
    await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: opts.unit_price }, maker.headers)
    return { designId, req }
  }

  const accept = (producer: any, designId: string, req: any, payment_mode: "full" | "deposit" = "full") =>
    api.post(
      `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
      { response_id: req.estimates[0].response_id, payment_mode },
      producer.headers
    )

  /** A two-stage job, maker A finished 6 pieces and is ready to hand over. */
  const stageJob = async (label: string, existingProducer?: any) => {
    const container = getContainer()
    const producer = existingProducer ?? (await makeProducer(label))
    const makerA = await makeMaker(`${label}-stitcher`, "stitching")
    const makerB = await makeMaker(`${label}-embroiderer`, "hand_embroidery")
    const designId = await newDesign(producer, label)
    const { req: r1 } = await askAndQuote(producer, makerA, designId, { quantity: 6, unit_price: 800 })
    const { req: r2 } = await askAndQuote(producer, makerB, designId, {
      quantity: 6,
      unit_price: 1500,
      technique: "hand_embroidery",
      after_request_id: r1.id,
    })
    const a1 = (await accept(producer, designId, r1)).data
    await payBill(a1.bill.id)
    const a2 = (await accept(producer, designId, r2)).data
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

    const transfers: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const handOver = async (courier: Record<string, any> | null) => {
      const sent = await fail(api.post(`/partners/production-runs/${runAId}/stage/handover`, { notes: "6 tops" }, makerA.headers))
      expect(sent.status).toBe(201)
      const transferId = sent.data.handover.transfer_id as string
      if (courier) {
        const shipment = await transfers.createInventoryShipments({
          carrier: "delhivery_b2b",
          awb: `9${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`,
          status: "in_transit",
          provider_refs: courier,
          metadata: { context: "goods_transfer", goods_transfer_id: transferId },
        })
        await transfers.updateGoodsTransfers({ id: transferId, shipment_id: shipment.id, status: "in_transit" })
      }
      return transferId
    }
    const receive = (transferId: string, received_quantity: number) =>
      fail(api.post(`/partners/production-runs/${runBId}/stage/receive`, { transfer_id: transferId, received_quantity }, makerB.headers))

    /** Ship 6, count 5: one piece (₹800) lost. Returns the loss row. */
    const loseOne = async (courier: Record<string, any> | null = { lrnum: "123456789" }) => {
      const transferId = await handOver(courier)
      const got = await receive(transferId, 5)
      expect(got.status).toBe(200)
      const [loss] = await transfers.listTransitLosses({ goods_transfer_id: transferId })
      expect(loss).toBeTruthy()
      return loss
    }

    return { producer, makerA, makerB, designId, jobA, jobB, runAId, runBId, bills, runs, transfers, loseOne, a1 }
  }

  return { fail, login, makeProducer, makeMaker, newDesign, askAndQuote, accept, payBill, pendingPayments, stageJob }
}
