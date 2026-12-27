/**
 * Producer flow hardening — the money between a producer, JYT and a maker.
 * Each case was a confirmed bug from the review-only bug hunt; each test went
 * red on main first (see the PR body for the main-branch result of each).
 *
 *  - a payment paid a moment before a cancel was cancelled under the money
 *    (withdraw an estimate; replace a pay link);
 *  - money on a cancelled bill could not be recorded as refunded;
 *  - a double tap recorded a refund twice, or opened two pay links;
 *  - a maker restated the price of an estimate job when completing it;
 *  - a paid later stage was stranded when the earlier maker declined.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-money-hardening
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { ESTIMATE_RUN_SOURCE } from "../../src/workflows/design-inquiries/estimate-job-constants"
import { withdrawEstimateAcceptanceWorkflow } from "../../src/workflows/design-inquiries/withdraw-estimate-acceptance"
import { payPurchaseBillWorkflow } from "../../src/workflows/inventory_orders/purchase-bill"
import { recordBillRefundWorkflow } from "../../src/workflows/inventory_orders/producer-purchase-remedy"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `money-${unique}@jyt.test`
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

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
  }

  const rate = (partnerId: string, technique = "stitching") =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique,
        unit: "piece",
        price_low: 800,
        price_high: 1000,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

  const fail = (p: Promise<any>) => p.catch((e) => e.response)
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const payuPaid = (async (_t?: string, _m?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })) as any
  const payPending = async (billId: string) => {
    const [row] = await bills().listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    expect(row).toBeTruthy()
    const out = await processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${row.id}`, txnid: `T-${row.id}` },
      { verifyTransaction: payuPaid }
    )
    expect(out.completed).toBe(true)
  }
  /** What the PayU settle writes, without running the job start. */
  const markPaid = (paymentId: string) =>
    getContainer()
      .resolve(ContainerRegistrationKeys.PG_CONNECTION)
      .raw(`update inventory_purchase_bill_payment set status = 'paid', paid_at = now() where id = ?`, [paymentId])

  /** A producer, a maker, a design and one accepted (unpaid) estimate. */
  const accepted = async (tag: string, payment_mode: "full" | "deposit" = "full") => {
    await ensureHouseStoreRegion(getContainer())
    const producer = await login(`producer-${tag}`)
    await makeProducer(producer.id)
    const maker = await login(`maker-${tag}`)
    await rate(maker.id)
    const designId = (
      await api.post("/partners/designs", { name: `Top ${tag}`, description: "x", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    const req = (
      await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [maker.id], facets: { technique: "stitching", quantity: 6 } }, producer.headers)
    ).data.estimate_request
    await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
      { response_id: req.estimates[0].response_id, payment_mode },
      producer.headers
    )
    return { producer, maker, designId, req, billId: took.data.bill.id as string }
  }

  beforeEach(async () => {
    await createAdminUser(getContainer())
  })

  it("withdrawing an estimate never cancels a payment that landed a moment before", async () => {
    const t = await accepted("withdraw")
    const [pending] = await bills().listPurchaseBillPayments({ bill_id: t.billId, status: "pending" })
    // The withdraw read the bill while the payment was pending; PayU then recorded it.
    const svc = bills()
    const original = svc.listPurchaseBillJobs.bind(svc)
    svc.listPurchaseBillJobs = async (...args: any[]) => {
      const rows = await original(...args)
      await markPaid(pending.id)
      return rows
    }
    try {
      await withdrawEstimateAcceptanceWorkflow(getContainer()).run({
        input: { producer_partner_id: t.producer.id, design_id: t.designId, inquiry_id: t.req.id },
      })
    } finally {
      svc.listPurchaseBillJobs = original
    }
    expect((await bills().retrievePurchaseBillPayment(pending.id)).status).toBe("paid")
    // JYT is told: money in for a job nobody will do.
    const n: any = getContainer().resolve(Modules.NOTIFICATION)
    const feed: any[] = await n.listNotifications({ channel: "feed", template: "admin-ui" }, { take: 200 })
    expect(feed.some((r) => r.data?.title === "Payment on a withdrawn estimate")).toBe(true)
  })

  it("replacing a pay link never cancels a payment that landed a moment before", async () => {
    const t = await accepted("relink")
    const [pending] = await bills().listPurchaseBillPayments({ bill_id: t.billId, status: "pending" })
    const svc = bills()
    const original = svc.retrievePurchaseBill.bind(svc)
    svc.retrievePurchaseBill = async (...args: any[]) => {
      const row = await original(...args)
      await markPaid(pending.id)
      return row
    }
    let error: any = null
    try {
      await payPurchaseBillWorkflow(getContainer()).run({ input: { bill_id: t.billId, buyer_partner_id: t.producer.id } })
    } catch (e) {
      error = e
    } finally {
      svc.retrievePurchaseBill = original
    }
    expect((await bills().retrievePurchaseBillPayment(pending.id)).status).toBe("paid")
    expect(String(error?.message ?? "")).toMatch(/just went through/)
  })

  it("a double tap on Pay leaves ONE open payment on the bill", async () => {
    const t = await accepted("doublepay")
    const [first] = await bills().listPurchaseBillPayments({ bill_id: t.billId, status: "pending" })
    await bills().updatePurchaseBillPayments({ id: first.id, status: "cancelled" })
    const pay = () =>
      payPurchaseBillWorkflow(getContainer())
        .run({ input: { bill_id: t.billId, buyer_partner_id: t.producer.id } })
        .catch((e: any) => e)
    await Promise.all([pay(), pay(), pay()])
    const open = await bills().listPurchaseBillPayments({ bill_id: t.billId, status: "pending" })
    expect(open).toHaveLength(1)
  })

  it("money on a cancelled bill can be recorded as refunded, once, even on a double tap", async () => {
    const svc = bills()
    const producer = await login("refund")
    const bill = await svc.createPurchaseBills({ buyer_partner_id: producer.id, currency_code: "inr", total: 4800, payment_mode: "full" })
    const pay = await svc.createPurchaseBillPayments({ bill_id: bill.id, kind: "full", amount: 4800 })
    await markPaid(pay.id)
    // Withdrawn after the money landed: everything paid is due back.
    await svc.updatePurchaseBills({ id: bill.id, status: "cancelled" })

    const record = () =>
      recordBillRefundWorkflow(getContainer())
        .run({ input: { bill_id: bill.id, amount: 4800, method: "bank_transfer", reference: "UTR1" } })
        .then(() => "ok")
        .catch((e: any) => String(e?.message ?? e))
    const results = await Promise.all([record(), record()])
    expect(results.filter((r) => r === "ok")).toHaveLength(1)
    const refunds: any[] = await svc.listPurchaseBillAdjustments({ bill_id: bill.id, kind: "refund", status: "active" })
    expect(refunds).toHaveLength(1)
    expect(Number(refunds[0].amount)).toBe(4800)
  })

  it("a double tap on Record refund records it once", async () => {
    const svc = bills()
    const producer = await login("refund2")
    const bill = await svc.createPurchaseBills({ buyer_partner_id: producer.id, currency_code: "inr", total: 4800, payment_mode: "full" })
    const pay = await svc.createPurchaseBillPayments({ bill_id: bill.id, kind: "full", amount: 4800 })
    await markPaid(pay.id)
    await svc.createPurchaseBillAdjustments({ bill_id: bill.id, kind: "credit", reason: "maker_declined", amount: 4800 })
    const record = () =>
      recordBillRefundWorkflow(getContainer())
        .run({ input: { bill_id: bill.id, amount: 4800, method: "upi", reference: "UPI1" } })
        .then(() => "ok")
        .catch((e: any) => String(e?.message ?? e))
    const results = await Promise.all([record(), record(), record()])
    expect(results.filter((r) => r === "ok")).toHaveLength(1)
    expect(await svc.listPurchaseBillAdjustments({ bill_id: bill.id, kind: "refund", status: "active" })).toHaveLength(1)
  })

  it("a maker cannot restate the price of an estimate job when completing it", async () => {
    const t = await accepted("price")
    await payPending(t.billId)
    const [job] = await bills().listPurchaseBillJobs({ bill_id: t.billId })
    const runs: any = getContainer().resolve("production_runs")
    const before = await runs.retrieveProductionRun(job.production_run_id)
    expect(before.metadata.source).toBe(ESTIMATE_RUN_SOURCE)
    for (const step of ["accept", "start", "finish"]) {
      await api.post(`/partners/production-runs/${job.production_run_id}/${step}`, {}, t.maker.headers)
    }
    const done = await fail(
      api.post(
        `/partners/production-runs/${job.production_run_id}/complete`,
        { produced_quantity: 6, partner_cost_estimate: 99999, cost_type: "total" },
        t.maker.headers
      )
    )
    expect(done.status).toBe(200)
    const after = await runs.retrieveProductionRun(job.production_run_id)
    expect(after.status).toBe("completed")
    expect(Number(after.partner_cost_estimate)).toBe(Number(before.partner_cost_estimate))
    expect(after.cost_type).toBe(before.cost_type)
  })

  it("the earlier maker declines: the paid later stage is held, the producer told, and it waits on the new maker", async () => {
    await ensureHouseStoreRegion(getContainer())
    const producer = await login("stage-producer")
    await makeProducer(producer.id)
    const stitcherA = await login("stitch-a")
    const stitcherC = await login("stitch-c")
    const embroiderer = await login("embroider")
    await rate(stitcherA.id, "stitching")
    await rate(stitcherC.id, "stitching")
    await rate(embroiderer.id, "hand_embroidery")
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    for (const p of [producer, stitcherA, stitcherC, embroiderer]) {
      const loc = (await (getContainer().resolve(Modules.STOCK_LOCATION) as any).createStockLocations({ name: `WH ${p.id.slice(-6)}` })).id
      await link.create([{ [PARTNER_MODULE]: { partner_id: p.id }, [Modules.STOCK_LOCATION]: { stock_location_id: loc } }])
    }
    const designId = (
      await api.post("/partners/designs", { name: "Two-stage top", description: "x", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    const ask = (body: any) => api.post(`/partners/designs/${designId}/estimate-requests`, body, producer.headers)
    const r1 = (await ask({ maker_ids: [stitcherA.id, stitcherC.id], facets: { technique: "stitching", quantity: 6 } })).data.estimate_request
    const r2 = (await ask({ maker_ids: [embroiderer.id], facets: { technique: "hand_embroidery", quantity: 6 }, after_request_id: r1.id })).data
      .estimate_request
    await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 800 }, stitcherA.headers)
    await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 850 }, stitcherC.headers)
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1200 }, embroiderer.headers)
    const responseOf = (req: any, makerId: string) => {
      const row = req.estimates.find((e: any) => e.maker?.id === makerId)
      expect(row).toBeTruthy()
      return row.response_id as string
    }
    const accept = (req: any, responseId: string) =>
      fail(api.post(`/partners/designs/${designId}/estimate-requests/${req.id}/accept`, { response_id: responseId, payment_mode: "full" }, producer.headers))

    const a1 = await accept(r1, responseOf(r1, stitcherA.id))
    expect(a1.status).toBe(201)
    await payPending(a1.data.bill.id)
    const [jobA] = await bills().listPurchaseBillJobs({ bill_id: a1.data.bill.id })
    const runs: any = getContainer().resolve("production_runs")
    const runA = await runs.retrieveProductionRun(jobA.production_run_id)
    expect(runA.partner_id).toBe(stitcherA.id)
    const a2 = await accept(r2, r2.estimates[0].response_id)
    expect(a2.status).toBe(201)
    await payPending(a2.data.bill.id)
    const [jobB] = await bills().listPurchaseBillJobs({ bill_id: a2.data.bill.id })
    let runB = await runs.retrieveProductionRun(jobB.production_run_id)
    expect(runB).toMatchObject({ status: "approved", depends_on_run_ids: [runA.id] })

    // Stitcher A declines the paid job.
    const declined = await fail(api.post(`/partners/production-runs/${runA.id}/decline`, { reason: "capacity" }, stitcherA.headers))
    expect(declined.status).toBe(200)
    const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, tries = 40) => {
      let v = await read()
      for (let i = 0; i < tries && !ok(v); i++) {
        await new Promise((r) => setTimeout(r, 250))
        v = await read()
      }
      return v
    }
    runB = await until(() => runs.retrieveProductionRun(runB.id), (r: any) => !!r.metadata?.stage?.earlier_declined)
    expect(runB.status).toBe("approved")
    expect(runB.metadata.stage).toMatchObject({ after_inquiry_id: r1.id, earlier_declined: { run_id: runA.id } })
    const n: any = getContainer().resolve(Modules.NOTIFICATION)
    const toProducer: any[] = await n.listNotifications({ receiver_id: producer.id, trigger_type: "estimate_stage_held" }, { take: 20 })
    expect(toProducer.length).toBeGreaterThan(0)
    const feed: any[] = await n.listNotifications({ channel: "feed", template: "admin-ui" }, { take: 500 })
    expect(feed.some((r) => r.data?.title === "Paid later stage held: earlier maker declined")).toBe(true)

    // The producer takes stitcher C for the earlier stage: the later stage now waits on C's run.
    const c1 = await accept(r1, responseOf(r1, stitcherC.id))
    expect(c1.status).toBe(201)
    await payPending(c1.data.bill.id)
    const [jobC] = await bills().listPurchaseBillJobs({ bill_id: c1.data.bill.id })
    const runC = await runs.retrieveProductionRun(jobC.production_run_id)
    expect(runC.partner_id).toBe(stitcherC.id)
    runB = await runs.retrieveProductionRun(runB.id)
    expect(runB).toMatchObject({ status: "approved", depends_on_run_ids: [runC.id] })
    expect(runB.metadata.stage).toMatchObject({ after_run_id: runC.id, repointed_from: runA.id })
    expect(runB.metadata.stage.earlier_declined).toBeUndefined()
  })
})
