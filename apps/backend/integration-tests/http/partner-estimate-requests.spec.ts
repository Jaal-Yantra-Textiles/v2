/**
 * #2753 S2c — a producer asks makers to price their design.
 *
 * Proves, over HTTP:
 *  - a producer sends their own design to two open makers with structured facets;
 *  - each maker sees the request in their inbox, pre-filled from THEIR rate card
 *    (rate × qty + setup fee, lead days);
 *  - a maker's submitted estimate is computed from its parts and firm 14 days;
 *    a decline needs no price; a price-less "can make" is refused;
 *  - the producer sees both side by side (firm / declined, and what the card said);
 *  - refusals: not a producer, a closed maker, yourself, a design you don't own,
 *    and a partner who wasn't asked cannot read it.
 *
 * #2753 S2d/S2e — accepting a firm estimate puts the job on a producer bill;
 * the maker gets it only once PayU confirms the deposit (or full amount).
 * Withdrawing an unpaid acceptance reopens the request; a maker's decline of a
 * paid job credits it back on the bill.
 *
 * #2753 QC — when the maker finishes, the producer gets a "Maker job quality
 * check" task; the balance cannot be paid and the maker's payout cannot be
 * approved until it is done, and the payout also waits for the bill paid in full.
 *
 * #2753 QC failed — a failed check sends the maker a rework task (twice); the
 * third failure credits the money back and rejects the maker's payout. JYT can
 * give a partial credit instead (off the bill and the payout), switch off an
 * unpaid link, and money PayU still takes on a switched-off link is recorded.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-estimate-requests
 */
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { Modules } from "@medusajs/framework/utils"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../src/modules/payment_submissions"
import { reviewPaymentSubmissionWorkflow } from "../../src/workflows/payment_submissions/review-payment-submission"
import {
  QUALITY_CHECK_TASK_PURPOSE,
  QUALITY_CHECK_TEMPLATE_NAME,
  REWORK_TEMPLATE_NAME,
  openEstimateJobQualityCheck,
} from "../../src/workflows/design-inquiries/estimate-job-quality-check"

jest.setTimeout(120 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  /** A partner with a login (needed to call partner routes). */
  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `est-${unique}@jyt.test`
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
    // Partners self-register as pending; makers must be active to be findable.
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
    await plans.createPartnerSubscriptions({
      partner_id: partnerId,
      plan_id: plan.id,
      status: "active",
      current_period_start: new Date(),
    })
  }

  const rate = (partnerId: string, extra: Record<string, unknown> = {}) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique: "hand_embroidery",
        unit: "piece",
        price_low: 1000,
        price_high: 1500,
        setup_fee: 500,
        lead_days: 20,
        source: "partner_quoted",
        status: "confirmed",
        ...extra,
      } as any,
    })

  const design = async (owner: { headers: any }, name = "Kantha shawl") => {
    const r = await api.post(
      "/partners/designs",
      { name, description: "for estimate", design_type: "Original", priority: "High" },
      owner.headers
    )
    return r.data.design.id as string
  }

  const FACETS = {
    technique: "hand_embroidery",
    style_text: "Dense kantha running stitch along both borders",
    material: "Merino wool",
    size: "200 × 70 cm",
    quantity: 12,
    complexity: "moderate",
    finishes: ["hand-rolled hem", "tassels"],
  }

  it("producer asks two makers, they answer from their rate cards, producer compares", async () => {
    const producer = await login("producer")
    await makeProducer(producer.id)
    const makerA = await login("maker-a")
    const makerB = await login("maker-b")
    await rate(makerA.id)
    await rate(makerB.id, { price_low: 800, setup_fee: 0, lead_days: 30 })
    // A derived rate on A must not become their price.
    await rate(makerA.id, { price_low: 1, source: "from_past_runs", status: "proposed" })
    const designId = await design(producer)

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [makerA.id, makerB.id], facets: FACETS, note: "Need these before Diwali" },
      producer.headers
    )
    expect(created.status).toBe(201)
    const request = created.data.estimate_request
    expect(request.facets).toMatchObject({ technique: "hand_embroidery", quantity: 12, finishes: ["hand-rolled hem", "tassels"] })
    expect(request.estimates).toHaveLength(2)
    for (const e of request.estimates) expect(e.state).toBe("awaiting")
    const cardA = request.estimates.find((e: any) => e.maker.id === makerA.id).from_rate_card
    expect(cardA).toMatchObject({ unit_price: 1000, setup_fee: 500, lead_days: 20, total: 12500 })

    // Maker A: in the inbox, as an estimate, pre-filled from their own card.
    const inbox = await api.get("/partners/inquiries", makerA.headers)
    const row = inbox.data.inquiries.find((i: any) => i.id === request.id)
    expect(row).toMatchObject({ kind: "estimate", facets: expect.objectContaining({ quantity: 12 }) })
    const detail = await api.get(`/partners/inquiries/${request.id}`, makerA.headers)
    expect(detail.data.inquiry.kind).toBe("estimate")
    expect(detail.data.response.prefill).toMatchObject({ unit_price: 1000, total: 12500 })
    expect(detail.data.questions).toHaveLength(0)

    // "Can make" without a price is refused.
    const priceless = await api
      .post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make" }, makerA.headers)
      .catch((e) => e.response)
    expect(priceless.status).toBe(400)

    // Maker A edits the price and submits; the total is computed server-side.
    const before = Date.now()
    const submitted = await api.post(
      `/partners/inquiries/${request.id}/submit`,
      { verdict: "can_make", unit_price: 950, setup_fee: 400, lead_time_days: 18, indicative_price: 1 },
      makerA.headers
    )
    expect(Number(submitted.data.response.indicative_price)).toBe(11800)
    const firm = new Date(submitted.data.response.firm_until).getTime()
    expect(firm - before).toBeGreaterThan(13.9 * 86400000)
    expect(firm - before).toBeLessThan(14.1 * 86400000)

    // Maker B declines — no price needed.
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "cannot_make", notes: "Booked till March" }, makerB.headers)

    // Producer compares.
    const list = await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)
    expect(list.data.count).toBe(1)
    const byMaker = Object.fromEntries(list.data.estimate_requests[0].estimates.map((e: any) => [e.maker.id, e]))
    expect(byMaker[makerA.id]).toMatchObject({
      state: "firm", unit_price: 950, setup_fee: 400, total: 11800, quantity: 12, lead_time_days: 18,
      from_rate_card: expect.objectContaining({ unit_price: 1000, total: 12500 }),
    })
    expect(byMaker[makerA.id].maker.name).toEqual(expect.any(String))
    expect(byMaker[makerB.id]).toMatchObject({ state: "declined", total: null, notes: "Booked till March" })

    // A partner who was not asked cannot read it.
    const outsider = await login("outsider")
    const peek = await api.get(`/partners/inquiries/${request.id}`, outsider.headers).catch((e) => e.response)
    expect(peek.status).toBe(404)

    // Makers cannot list the producer's comparison (not their design).
    const theirView = await api.get(`/partners/designs/${designId}/estimate-requests`, makerA.headers).catch((e) => e.response)
    expect(theirView.status).toBeGreaterThanOrEqual(400)
  })

  /** S2d — waits for an async subscriber to have done its work. */
  const until = async <T,>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 20000) => {
    const end = Date.now() + ms
    let v = await read()
    while (!ok(v) && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 300))
      v = await read()
    }
    return v
  }

  // S2e — PayU stand-ins: the settle path re-verifies with PayU, injected here.
  // PayU's own record of a genuine txn carries the udf1 it was paid against.
  const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
  const payuNotPaid = async () => ({ paid: false, status: "failure", amount: null, raw: {} })
  const pendingPaymentId = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({
      bill_id: billId,
      status: "pending",
    })
    expect(rows).toHaveLength(1)
    return rows[0].id as string
  }
  const webhook = (paymentId: string, verify: any) =>
    processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${paymentId}`, txnid: `T-${paymentId}` },
      { verifyTransaction: verify }
    )

  it("S2d/S2e: accepting bills the estimate; the maker gets the job only once the deposit is paid; decline credits it back", async () => {
    // Work orders project into the house store; without its region the
    // producer's job has no order to open.
    await ensureHouseStoreRegion(getContainer())
    const producer = await login("producer-s2d")
    await makeProducer(producer.id)
    const makerA = await login("maker-s2d-a")
    const makerB = await login("maker-s2d-b")
    await rate(makerA.id)
    await rate(makerB.id, { price_low: 800, setup_fee: 0 })
    const designId = await design(producer, "Accepted shawl")

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [makerA.id, makerB.id], facets: FACETS },
      producer.headers
    )
    const requestId = created.data.estimate_request.id
    const responseOf = (makerId: string) =>
      created.data.estimate_request.estimates.find((e: any) => e.maker.id === makerId).response_id
    const accept = (makerId: string, who = producer, extra: Record<string, unknown> = {}) =>
      api
        .post(
          `/partners/designs/${designId}/estimate-requests/${requestId}/accept`,
          { response_id: responseOf(makerId), ...extra },
          who.headers
        )
        .catch((e) => e.response)
    const makerRunsFor = async (makerId: string) => {
      const runs: any = getContainer().resolve("production_runs")
      return (await runs.listProductionRuns({ partner_id: makerId, design_id: designId })) as any[]
    }

    // Not sent yet → cannot be accepted.
    const early = await accept(makerA.id)
    expect(early.status).toBe(400)
    expect(early.data.message).toMatch(/not sent/)

    await api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 950, setup_fee: 400, lead_time_days: 18 }, makerA.headers)
    await api.post(`/partners/inquiries/${requestId}/submit`, { verdict: "can_make", unit_price: 800 }, makerB.headers)

    // Someone who doesn't own the design cannot accept on it.
    const stranger = await accept(makerB.id, makerA)
    expect(stranger.status).toBeGreaterThanOrEqual(400)

    // Accept maker B (₹800 × 12 = ₹9,600): a bill, 50% deposit due, NO job yet.
    const ok = await accept(makerB.id)
    expect(ok.status).toBe(201)
    const bill = ok.data.bill
    expect(bill).toMatchObject({ total: 9600, payment_mode: "deposit", status: "awaiting_payment", paid: 0 })
    expect(bill.due_now).toEqual({ kind: "deposit", amount: 4800 })
    expect(bill.jobs).toHaveLength(1)
    expect(bill.jobs[0]).toMatchObject({ status: "awaiting_payment", amount: 9600, quantity: 12, maker: { id: makerB.id } })
    expect(await makerRunsFor(makerB.id)).toHaveLength(0)

    // One request is one job.
    const again = await accept(makerA.id)
    expect(again.status).toBe(400)
    expect(again.data.message).toMatch(/already been accepted/)

    const readR1 = async () =>
      (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data.estimate_requests.find(
        (r: any) => r.id === requestId
      )
    let r1 = await readR1()
    let byMaker = Object.fromEntries(r1.estimates.map((e: any) => [e.maker.id, e]))
    expect(r1.status).toBe("closed")
    expect(byMaker[makerB.id]).toMatchObject({
      state: "accepted",
      production_run_id: null,
      job: null,
      bill: { id: bill.id, job_status: "awaiting_payment", due_now: { kind: "deposit", amount: 4800 } },
    })

    // A webhook PayU does not confirm sends nothing.
    const payId = await pendingPaymentId(bill.id)
    const refused = await webhook(payId, payuNotPaid)
    expect(refused.completed).toBe(false)
    expect(await makerRunsFor(makerB.id)).toHaveLength(0)

    // The deposit is confirmed → the maker's job at the estimate's price.
    const paid = await webhook(payId, payuPaid)
    expect(paid.completed).toBe(true)
    let makerRuns = await makerRunsFor(makerB.id)
    expect(makerRuns).toHaveLength(1)
    const makerRun = makerRuns[0]
    // #2791 — the maker's run carries what the MAKER is paid: ₹9,600 less JYT's 15%.
    expect(makerRun).toMatchObject({ status: "sent_to_partner", quantity: 12, partner_cost_estimate: 8160, cost_type: "total" })
    expect(makerRun.metadata.estimate).toMatchObject({ total: 9600, commission_bps: 1500, maker_receives: 8160 })
    expect(makerRun.metadata).toMatchObject({
      source: "partner.estimate_accepted",
      producer_partner_id: producer.id,
      purchase_bill_id: bill.id,
    })
    const runs: any = getContainer().resolve("production_runs")
    const producerRun = await runs.retrieveProductionRun(makerRun.parent_run_id)
    expect(producerRun).toMatchObject({ partner_id: producer.id, status: "approved", execution_mode: "outsourced", sub_partner_id: makerB.id })
    expect(producerRun.metadata.source).toBe("partner.self_serve")

    // PayU's duplicate webhook makes no second job.
    await webhook(payId, payuPaid)
    expect(await makerRunsFor(makerB.id)).toHaveLength(1)

    // The producer can open their own job ("View job"). Found in the browser
    // run 2026-12-05: their run waits at `approved`, which the projection never
    // linked to them, so the order 404'd.
    const ownRun = await api.get(`/partners/production-runs/${producerRun.id}`, producer.headers)
    const ownOrderId = ownRun.data.unified_order_id
    expect(ownOrderId).toBeTruthy()
    const ownOrder = await api
      .get(`/partners/orders/${ownOrderId}`, producer.headers)
      .catch((e) => e.response)
    expect(ownOrder.status).toBe(200)

    r1 = await readR1()
    byMaker = Object.fromEntries(r1.estimates.map((e: any) => [e.maker.id, e]))
    expect(byMaker[makerB.id]).toMatchObject({
      state: "accepted",
      production_run_id: makerRun.id,
      job: { maker_run_id: makerRun.id, maker_run_status: "sent_to_partner", producer_run_id: producerRun.id },
      bill: { status: "deposit_paid", job_status: "sent", paid: 4800, due_now: { kind: "balance", amount: 4800 } },
    })

    // Paid for → can no longer be withdrawn.
    const lateWithdraw = await api
      .post(`/partners/designs/${designId}/estimate-requests/${requestId}/withdraw`, {}, producer.headers)
      .catch((e) => e.response)
    expect(lateWithdraw.status).toBe(400)

    // The maker sees their run and can accept it; that starts the producer's too.
    const seen = await api.get(`/partners/production-runs/${makerRun.id}`, makerB.headers)
    expect(seen.status).toBe(200)
    const accepted = await api.post(`/partners/production-runs/${makerRun.id}/accept`, {}, makerB.headers)
    expect(accepted.data.production_run.status).toBe("in_progress")
    expect((await runs.retrieveProductionRun(producerRun.id)).status).toBe("in_progress")

    // ── A second request: withdraw before paying, then pay in full, then the maker declines.
    const second = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [makerA.id, makerB.id], facets: FACETS },
      producer.headers
    )
    const r2 = second.data.estimate_request
    const resp2 = (id: string) => r2.estimates.find((e: any) => e.maker.id === id).response_id
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 950 }, makerA.headers)
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 800 }, makerB.headers)
    const accept2 = (makerId: string, body: Record<string, unknown> = {}) =>
      api
        .post(`/partners/designs/${designId}/estimate-requests/${r2.id}/accept`, { response_id: resp2(makerId), ...body }, producer.headers)
        .catch((e) => e.response)
    const readR2 = async () =>
      (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data.estimate_requests.find(
        (r: any) => r.id === r2.id
      )

    // Accepted, then withdrawn before paying: the bill is cancelled and the request reopens.
    const first = await accept2(makerB.id)
    expect(first.status).toBe(201)
    const withdrawn = await api.post(`/partners/designs/${designId}/estimate-requests/${r2.id}/withdraw`, {}, producer.headers)
    expect(withdrawn.status).toBe(200)
    let back = await readR2()
    expect(back.status).toBe("open")
    byMaker = Object.fromEntries(back.estimates.map((e: any) => [e.maker.id, e]))
    expect(byMaker[makerB.id]).toMatchObject({ state: "firm", accepted_at: null, bill: null })
    const cancelledBill = await api.get(`/partners/purchase-bills/${first.data.bill.id}`, producer.headers)
    expect(cancelledBill.data.bill.status).toBe("cancelled")

    // Same maker again, in full this time.
    const took = await accept2(makerB.id, { payment_mode: "full" })
    expect(took.status).toBe(201)
    expect(took.data.bill.due_now).toEqual({ kind: "full", amount: 9600 })
    await webhook(await pendingPaymentId(took.data.bill.id), payuPaid)
    const run2 = (await makerRunsFor(makerB.id)).find((r: any) => r.metadata?.design_inquiry_id === r2.id)
    expect(run2).toBeTruthy()

    // The maker declines → runs cancelled, request reopens, the money shows as owed back.
    await api.post(`/partners/production-runs/${run2.id}/decline`, { reason: "capacity" }, makerB.headers)
    back = await until(readR2, (r: any) => r.status === "open")
    byMaker = Object.fromEntries(back.estimates.map((e: any) => [e.maker.id, e]))
    expect(back.status).toBe("open")
    expect(byMaker[makerB.id]).toMatchObject({ state: "turned_down", production_run_id: null })
    // The cancel cascade is the subscriber's LAST step (after the request
    // reopens), and the maker's run now carries its steps to cancel too.
    const cancelledRun = (id: string) =>
      until(() => runs.retrieveProductionRun(id), (r: any) => r.status === "cancelled")
    expect((await cancelledRun(run2.parent_run_id)).status).toBe("cancelled")
    expect((await cancelledRun(run2.id)).status).toBe("cancelled")
    const refundBill = (await api.get(`/partners/purchase-bills/${took.data.bill.id}`, producer.headers)).data.bill
    expect(refundBill).toMatchObject({ paid: 9600, credits: 9600, refund_due: 9600, due_now: null })
    expect(refundBill.jobs[0].status).toBe("cancelled")
    expect(refundBill.adjustments[0]).toMatchObject({ kind: "credit", reason: "maker_declined", amount: 9600 })

    // The maker who turned it down cannot be re-accepted; another firm estimate can.
    const reTake = await accept2(makerB.id)
    expect(reTake.status).toBe(400)
    expect(reTake.data.message).toMatch(/turned the job down/)
    const other = await accept2(makerA.id)
    expect(other.status).toBe(201)
    expect(other.data.bill.total).toBe(11400)
  })

  it("QC: the maker finishes → the producer checks the work → only then the balance, and the maker's payout after the bill is paid", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const adminHeaders = await getAuthHeaders(api)

    const producer = await login("producer-qc")
    await makeProducer(producer.id)
    const maker = await login("maker-qc")
    await rate(maker.id, { price_low: 800, setup_fee: 0 })
    const designId = await design(producer, "Checked shawl")

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [maker.id], facets: FACETS },
      producer.headers
    )
    const request = created.data.estimate_request
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
      { response_id: request.estimates[0].response_id },
      producer.headers
    )
    expect(took.status).toBe(201)
    const billId = took.data.bill.id as string
    await webhook(await pendingPaymentId(billId), payuPaid)

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
    expect(job).toMatchObject({ status: "sent", quality_check_task_id: null, quality_checked_at: null })
    const makerRun = await runs.retrieveProductionRun(job.production_run_id)

    const readBill = async () => (await api.get(`/partners/purchase-bills/${billId}`, producer.headers)).data.bill
    const payBalance = () =>
      api.post(`/partners/purchase-bills/${billId}/pay`, {}, producer.headers).catch((e) => e.response)
    const readEstimate = async () =>
      (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data.estimate_requests.find(
        (r: any) => r.id === request.id
      ).estimates[0]

    // Deposit in, maker still working: the balance is due but held.
    let bill = await readBill()
    expect(bill).toMatchObject({ status: "deposit_paid", due_now: { kind: "balance", amount: 4800 }, balance_on_hold: true })
    let refused = await payBalance()
    expect(refused.status).toBe(400)
    expect(refused.data.message).toMatch(/checked the maker's work/)
    expect((await readEstimate()).bill).toMatchObject({ balance_on_hold: true, quality_check_task_id: null })

    // The maker does the job and completes it.
    await api.post(`/partners/production-runs/${makerRun.id}/accept`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/start`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/finish`, {}, maker.headers)
    const done = await api.post(`/partners/production-runs/${makerRun.id}/complete`, { produced_quantity: 12 }, maker.headers)
    expect(done.data.production_run.status).toBe("completed")

    // → the producer gets the quality-check task, done for THEIR run.
    const opened = await until(
      async () => (await bills.listPurchaseBillJobs({ id: job.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
    const taskId = opened.quality_check_task_id as string
    expect(taskId).toBeTruthy()
    const task: any = await (container.resolve("tasks") as any).retrieveTask(taskId)
    expect(task).toMatchObject({ title: QUALITY_CHECK_TEMPLATE_NAME, status: "pending" })
    expect(task.metadata).toMatchObject({ purpose: QUALITY_CHECK_TASK_PURPOSE, purchase_bill_job_id: job.id, maker_run_id: makerRun.id })
    // Never one of the run's own steps (those are force-completed with a run).
    expect(task.metadata.production_run_id).toBeUndefined()
    const [forRun] = await runs.listProductionRunPartnerTasks({ task_id: taskId })
    expect(forRun).toMatchObject({ production_run_id: makerRun.parent_run_id, partner_id: producer.id })
    const producerTasks = await api.get(`/partners/assigned-tasks`, producer.headers)
    expect(JSON.stringify(producerTasks.data)).toContain(taskId)

    // A repeated completion event opens no second task.
    expect(await openEstimateJobQualityCheck(container, makerRun.id)).toEqual({ opened: false, reason: "already_open" })

    // Still held until the producer finishes the check.
    refused = await payBalance()
    expect(refused.status).toBe(400)
    expect((await readEstimate()).bill).toMatchObject({ balance_on_hold: true, quality_check_task_id: taskId })

    // The maker's payout is drafted on completion — but cannot be approved yet.
    // (A producer design carries no stored cost: the draft is priced from the run. #3098 broke this.)
    const submissions: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
    const drafted = await until(
      () => submissions.listPaymentSubmissions({ partner_id: maker.id }) as Promise<any[]>,
      (rows) => rows.length > 0
    )
    expect(drafted).toHaveLength(1)
    const submissionId = drafted[0].id as string
    await submissions.updatePaymentSubmissions({ id: submissionId, status: "Pending" })
    const method = await api.post(
      `/admin/payments/partners/${maker.id}/methods`,
      { type: "bank_account", account_name: "Maker", account_number: "123456789", bank_name: "Test Bank", ifsc_code: "TEST0001234" },
      adminHeaders
    )
    expect(method.status).toBe(201)
    const approve = () =>
      reviewPaymentSubmissionWorkflow(container)
        .run({ input: { submission_id: submissionId, action: "approve", reviewed_by: "test-admin" } })
        .then(() => null)
        .catch((e: any) => String(e?.message ?? e))
    expect(await approve()).toMatch(/estimate job.*has not finished checking/)

    // The producer finishes the check → the balance is payable.
    const finished = await api.post(`/partners/assigned-tasks/${taskId}/finish`, {}, producer.headers)
    expect(finished.status).toBe(200)
    const checked = (await bills.listPurchaseBillJobs({ id: job.id }))[0]
    expect(checked.quality_checked_at).toBeTruthy()
    bill = await readBill()
    expect(bill).toMatchObject({ balance_on_hold: false, due_now: { kind: "balance", amount: 4800 } })
    expect(bill.jobs[0]).toMatchObject({ quality_check_task_id: taskId })
    expect(bill.jobs[0].quality_checked_at).toBeTruthy()

    // Checked but the balance not in yet: the payout still waits.
    expect(await approve()).toMatch(/has not paid the balance/)

    const asked = await payBalance()
    expect(asked.status).toBe(200)
    await webhook(await pendingPaymentId(billId), payuPaid)
    expect((await readBill()).status).toBe("paid")

    // Checked and paid in full → the maker's payout can be approved.
    expect(await approve()).toBeNull()
    expect((await submissions.retrievePaymentSubmission(submissionId)).status).toBe("Approved")
  })

  /** #2753 QC — a deposit-paid job whose maker has finished; the producer's check is open. */
  const jobAwaitingCheck = async (tag: string) => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    const producer = await login(`producer-${tag}`)
    await makeProducer(producer.id)
    const maker = await login(`maker-${tag}`)
    await rate(maker.id, { price_low: 800, setup_fee: 0 })
    const designId = await design(producer, `QC ${tag}`)
    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [maker.id], facets: FACETS },
      producer.headers
    )
    const request = created.data.estimate_request
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
      { response_id: request.estimates[0].response_id },
      producer.headers
    )
    const billId = took.data.bill.id as string
    await webhook(await pendingPaymentId(billId), payuPaid)
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
    const runId = job.production_run_id as string
    for (const step of ["accept", "start", "finish"]) {
      await api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers)
    }
    const completed = await api
      .post(
        `/partners/production-runs/${runId}/complete`,
        { produced_quantity: 12 },
        maker.headers
      )
      .catch((e) => e.response)
    expect([completed.status, completed.status === 200 ? "ok" : completed.data?.message]).toEqual([200, "ok"])
    const readJob = async () => (await bills.listPurchaseBillJobs({ id: job.id }, { relations: ["checks"] }))[0]
    const opened = await until(readJob, (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming")
    return { container, producer, maker, designId, billId, jobId: job.id as string, runId, bills, readJob, firstTask: opened.quality_check_task_id as string }
  }

  it("waived (founder 2026-12-23): JYT waives the deposit and the balance; the bill stays, no money, the job still runs and the maker is still paid", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const adminHeaders = await getAuthHeaders(api)

    const producer = await login("producer-waive")
    await makeProducer(producer.id)
    const maker = await login("maker-waive")
    await rate(maker.id, { price_low: 800, setup_fee: 0 })
    const designId = await design(producer, "Waived shawl")

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [maker.id], facets: FACETS },
      producer.headers
    )
    const request = created.data.estimate_request
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
      { response_id: request.estimates[0].response_id },
      producer.headers
    )
    const billId = took.data.bill.id as string
    const openLinkPayment = await pendingPaymentId(billId)

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const readBill = async () => (await api.get(`/partners/purchase-bills/${billId}`, producer.headers)).data.bill
    const waive = (body: Record<string, unknown>, headers: any = adminHeaders) =>
      api.post(`/admin/purchase-bills/${billId}/waive`, body, headers).catch((e) => e.response)

    // A partner cannot waive their own bill; a reason is required; nothing else is accepted.
    expect((await waive({ reason: "let me off" }, producer.headers)).status).toBe(401)
    expect((await waive({})).status).toBe(400)
    expect((await waive({ reason: "test", amount: 1 })).status).toBe(400)

    // Preview: says what would be waived and changes nothing.
    const preview = await waive({ reason: "workflow test", preview: true })
    expect(preview.status).toBe(200)
    expect(preview.data.waived).toMatchObject({ preview: true, step: { kind: "deposit", amount: 4800 }, payment_id: null })
    expect((await readBill()).status).toBe("awaiting_payment")
    expect((await bills.listPurchaseBillJobs({ bill_id: billId }))[0].status).toBe("awaiting_payment")

    // Waive the deposit: recorded, the open link is switched off, the maker gets the job.
    const first = await waive({ reason: "workflow test" })
    expect(first.status).toBe(200)
    expect(first.data.waived).toMatchObject({ preview: false, step: { kind: "deposit", amount: 4800 } })
    expect(first.data.waived.cancelled_link.payment_id).toBe(openLinkPayment)
    expect(first.data.waived.started_job_ids).toHaveLength(1)
    const rows = await bills.listPurchaseBillPayments({ bill_id: billId })
    expect(rows.find((p: any) => p.id === openLinkPayment).status).toBe("cancelled")
    const waivedRow = rows.find((p: any) => p.status === "waived")
    expect(waivedRow).toMatchObject({ kind: "deposit", waived_reason: "workflow test", paid_at: null, payu_txnid: null })
    expect(Number(waivedRow.amount)).toBe(4800)
    expect(waivedRow.waived_by).toBeTruthy()
    expect(waivedRow.waived_at).toBeTruthy()

    let bill = await readBill()
    expect(bill).toMatchObject({
      status: "deposit_paid",
      total: 9600,
      paid: 0,
      waived: 4800,
      refund_due: 0,
      due_now: { kind: "balance", amount: 4800 },
      balance_on_hold: true,
    })
    const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
    expect(job.status).toBe("sent")
    const makerRun = await runs.retrieveProductionRun(job.production_run_id)
    expect(makerRun).toMatchObject({ partner_id: maker.id, status: "sent_to_partner" })

    // The balance waits for the producer's check, waived or paid.
    const early = await waive({ reason: "workflow test" })
    expect(early.status).toBe(400)
    expect(early.data.message).toMatch(/quality check/)
    expect((await bills.listPurchaseBillPayments({ bill_id: billId })).filter((p: any) => p.status === "waived")).toHaveLength(1)

    await api.post(`/partners/production-runs/${makerRun.id}/accept`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/start`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/finish`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/complete`, { produced_quantity: 12 }, maker.headers)
    const opened = await until(
      async () => (await bills.listPurchaseBillJobs({ id: job.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
    await api.post(`/partners/assigned-tasks/${opened.quality_check_task_id}/finish`, {}, producer.headers)

    const submissions: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
    const drafted = await until(
      () => submissions.listPaymentSubmissions({ partner_id: maker.id }) as Promise<any[]>,
      (r) => r.length > 0
    )
    const submissionId = drafted[0].id as string
    await submissions.updatePaymentSubmissions({ id: submissionId, status: "Pending" })
    await api.post(
      `/admin/payments/partners/${maker.id}/methods`,
      { type: "bank_account", account_name: "Maker", account_number: "123456789", bank_name: "Test Bank", ifsc_code: "TEST0001234" },
      adminHeaders
    )
    const approve = () =>
      reviewPaymentSubmissionWorkflow(container)
        .run({ input: { submission_id: submissionId, action: "approve", reviewed_by: "test-admin" } })
        .then(() => null)
        .catch((e: any) => String(e?.message ?? e))
    expect(await approve()).toMatch(/has not paid the balance/)

    // Waive the balance: the bill is done with no money on it, and nothing is owed back.
    const second = await waive({ reason: "workflow test, balance" })
    expect(second.status).toBe(200)
    expect(second.data.waived.step).toEqual({ kind: "balance", amount: 4800 })
    bill = await readBill()
    expect(bill).toMatchObject({ status: "paid", paid: 0, waived: 9600, refund_due: 0, due_now: null })
    expect(bill.payments.filter((p: any) => p.status === "waived")).toHaveLength(2)

    // Nothing left to waive.
    const third = await waive({ reason: "again" })
    expect(third.status).toBe(400)
    expect(third.data.message).toMatch(/nothing to waive/i)

    // The maker did the work: their payout goes ahead, in full less JYT's share.
    expect(await approve()).toBeNull()
    expect((await submissions.retrievePaymentSubmission(submissionId)).status).toBe("Approved")
  })

  it("waived whole (founder 2026-12-23): the whole bill is waived at the start; the maker works, and is paid after the producer's check", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const adminHeaders = await getAuthHeaders(api)

    const producer = await login("producer-waive-all")
    await makeProducer(producer.id)
    const maker = await login("maker-waive-all")
    await rate(maker.id, { price_low: 800, setup_fee: 0 })
    const designId = await design(producer, "Fully waived shawl")
    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [maker.id], facets: FACETS },
      producer.headers
    )
    const request = created.data.estimate_request
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
      { response_id: request.estimates[0].response_id },
      producer.headers
    )
    const billId = took.data.bill.id as string
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const readBill = async () => (await api.get(`/partners/purchase-bills/${billId}`, producer.headers)).data.bill

    const preview = await api.post(`/admin/purchase-bills/${billId}/waive`, { reason: "our own job", whole: true, preview: true }, adminHeaders)
    expect(preview.data.waived).toMatchObject({ preview: true, step: { kind: "full", amount: 9600 } })
    expect((await readBill()).status).toBe("awaiting_payment")

    const done = await api.post(`/admin/purchase-bills/${billId}/waive`, { reason: "our own job", whole: true }, adminHeaders)
    expect(done.status).toBe(200)
    expect(done.data.waived).toMatchObject({ step: { kind: "full", amount: 9600 } })
    expect(done.data.waived.started_job_ids).toHaveLength(1)
    const waivedRows = (await bills.listPurchaseBillPayments({ bill_id: billId })).filter((p: any) => p.status === "waived")
    expect(waivedRows).toHaveLength(1)
    expect(Number(waivedRows[0].amount)).toBe(9600)
    let bill = await readBill()
    expect(bill).toMatchObject({ status: "paid", total: 9600, paid: 0, waived: 9600, refund_due: 0, due_now: null, pay_link: null })
    // The producer cannot be asked to pay it, and it cannot be waived twice.
    expect((await api.post(`/partners/purchase-bills/${billId}/pay`, {}, producer.headers).catch((e) => e.response)).status).toBe(400)
    expect((await api.post(`/admin/purchase-bills/${billId}/waive`, { reason: "again", whole: true }, adminHeaders).catch((e) => e.response)).status).toBe(400)

    const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
    expect(job.status).toBe("sent")
    const makerRun = await runs.retrieveProductionRun(job.production_run_id)
    await api.post(`/partners/production-runs/${makerRun.id}/accept`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/start`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/finish`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/complete`, { produced_quantity: 12 }, maker.headers)

    // The maker's bill comes at the end; JYT pays it, but only after the producer's check.
    const submissions: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
    const drafted = await until(
      () => submissions.listPaymentSubmissions({ partner_id: maker.id }) as Promise<any[]>,
      (r) => r.length > 0
    )
    const submissionId = drafted[0].id as string
    // 12 pieces at 800 = 9,600, less JYT's 15%.
    expect(Number(drafted[0].total_amount)).toBe(8160)
    await submissions.updatePaymentSubmissions({ id: submissionId, status: "Pending" })
    await api.post(
      `/admin/payments/partners/${maker.id}/methods`,
      { type: "bank_account", account_name: "Maker", account_number: "123456789", bank_name: "Test Bank", ifsc_code: "TEST0001234" },
      adminHeaders
    )
    const approve = () =>
      reviewPaymentSubmissionWorkflow(container)
        .run({ input: { submission_id: submissionId, action: "approve", reviewed_by: "test-admin" } })
        .then(() => null)
        .catch((e: any) => String(e?.message ?? e))
    expect(await approve()).toMatch(/has not finished checking/)

    const opened = await until(
      async () => (await bills.listPurchaseBillJobs({ id: job.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
    await api.post(`/partners/assigned-tasks/${opened.quality_check_task_id}/finish`, {}, producer.headers)
    expect(await approve()).toBeNull()
    bill = await readBill()
    expect(bill).toMatchObject({ status: "paid", paid: 0, waived: 9600, refund_due: 0 })
  })

  it("QC failed: the maker reworks twice; the third failure returns the money and the maker is not paid", async () => {
    const t = await jobAwaitingCheck("fail")
    await createAdminUser(t.container)
    const adminHeaders = await getAuthHeaders(api)
    const fail = (notes?: string, who = t.producer) =>
      api.post(`/partners/estimate-jobs/${t.jobId}/quality-check`, { result: "failed", ...(notes ? { notes } : {}) }, who.headers).catch((e) => e.response)
    const readBill = async () => (await api.get(`/partners/purchase-bills/${t.billId}`, t.producer.headers)).data.bill

    // A failure must say what is wrong; only the producer whose bill it is may decide.
    expect((await fail()).status).toBe(400)
    expect((await fail("seams open", t.maker)).status).toBe(404)

    let task = t.firstTask
    for (let round = 1; round <= 2; round++) {
      const r = await fail(`round ${round}: hems uneven`)
      expect(r.status).toBe(201)
      expect(r.data.check).toMatchObject({ outcome: "rework", reworks_used: round })
      const job = await t.readJob()
      expect(job.quality_check_task_id).toBeNull()
      expect(job.rework_task_id).toBe(r.data.check.rework_task_id)
      const tasks: any = t.container.resolve("tasks")
      expect((await tasks.retrieveTask(task)).status).toBe("cancelled")
      const rework = await tasks.retrieveTask(job.rework_task_id)
      expect(rework.title).toBe(REWORK_TEMPLATE_NAME)
      expect(rework.description).toContain(`round ${round}: hems uneven`)
      // While the maker reworks: nothing to decide, the balance still held.
      expect((await fail("again")).status).toBe(400)
      expect((await readBill()).balance_on_hold).toBe(true)
      // The producer "finishing" their old, closed check releases nothing.
      await api.post(`/partners/assigned-tasks/${task}/finish`, {}, t.producer.headers).catch(() => null)
      expect((await t.readJob()).quality_checked_at).toBeNull()

      // The maker finishes the rework → the producer gets a new check.
      const done = await api.post(`/partners/assigned-tasks/${job.rework_task_id}/finish`, {}, t.maker.headers)
      expect(done.status).toBe(200)
      const after = await t.readJob()
      expect(after.rework_task_id).toBeNull()
      expect(after.quality_check_task_id).toBeTruthy()
      expect(after.quality_check_task_id).not.toBe(task)
      task = after.quality_check_task_id
    }

    // The maker's payout was drafted on completion; submitted, it is still held.
    const submissions: any = t.container.resolve(PAYMENT_SUBMISSIONS_MODULE)
    const [draft] = await until(
      () => submissions.listPaymentSubmissions({ partner_id: t.maker.id }) as Promise<any[]>,
      (rows) => rows.length > 0
    )
    await submissions.updatePaymentSubmissions({ id: draft.id, status: "Pending" })

    // A design with no product banks nothing on completion (verified: no location,
    // no lines). When the producer's design HAS a product, completion records
    // what it banked in stocked_lines (production-run-planned-output spec).
    // Give this run exactly that: 12 pieces of one item at the maker's location,
    // 2 of them already reserved for an order.
    const runs: any = t.container.resolve("production_runs")
    const inventory: any = t.container.resolve(Modules.INVENTORY)
    const loc = await (t.container.resolve(Modules.STOCK_LOCATION) as any).createStockLocations({ name: `Maker warehouse ${Date.now()}` })
    const item = await inventory.createInventoryItems({ sku: `qc-fail-${Date.now()}`, title: "QC failed piece" })
    await inventory.createInventoryLevels({ inventory_item_id: item.id, location_id: loc.id, stocked_quantity: 12 })
    await inventory.createReservationItems({ inventory_item_id: item.id, location_id: loc.id, quantity: 2, description: "held for an order" })
    await runs.updateProductionRuns({
      id: t.runId,
      stocked_at_location_id: loc.id,
      stocked_quantity: 12,
      stocked_lines: [{ inventory_item_id: item.id, location_id: loc.id, quantity: 12 }],
    })
    const levelOf = async () =>
      (await inventory.listInventoryLevels({ inventory_item_id: item.id, location_id: loc.id }))[0]

    // Third failure → money back.
    const last = await fail("still uneven")
    expect(last.status).toBe(201)
    expect(last.data.check).toMatchObject({ outcome: "money_back", credit_amount: 9600, refund_due: 4800, reworks_used: 2 })
    const job = await t.readJob()
    expect(job.status).toBe("cancelled")
    expect(job.checks.map((c: any) => c.outcome).sort()).toEqual(["money_back", "rework", "rework"])
    const bill = await readBill()
    expect(bill).toMatchObject({ paid: 4800, credits: 9600, owed_total: 0, refund_due: 4800, due_now: null })
    expect(bill.adjustments.find((a: any) => a.reason === "replacements_exhausted")).toMatchObject({ amount: 9600 })
    expect((await submissions.retrievePaymentSubmission(draft.id)).status).toBe("Rejected")

    // The failed pieces left the stock count — never the 2 held for an order.
    const level = await levelOf()
    expect(Number(level.stocked_quantity)).toBe(2)
    expect(Number(level.reserved_quantity)).toBe(2)
    const moneyBack = job.checks.find((c: any) => c.outcome === "money_back")
    expect(moneyBack.stock_moves).toEqual({
      unrecorded: false,
      removed: [{ inventory_item_id: item.id, location_id: loc.id, quantity: 10 }],
      not_removed: [{ inventory_item_id: item.id, location_id: loc.id, quantity: 2 }],
    })

    // JYT sees it the same way.
    const listed = await api.get(`/admin/estimate-jobs?maker_partner_id=${t.maker.id}`, adminHeaders)
    expect(listed.data.estimate_jobs).toHaveLength(1)
    expect(listed.data.estimate_jobs[0]).toMatchObject({
      id: t.jobId,
      state: "cancelled",
      reworks_used: 2,
      payout_hold: { reason: "job_cancelled" },
      bill: { refund_due: 4800 },
    })
  })

  it("JYT: a partial credit lowers the bill and the maker's payout; an unused link is switched off; PayU money on it is still recorded", async () => {
    const t = await jobAwaitingCheck("credit")
    await createAdminUser(t.container)
    const adminHeaders = await getAuthHeaders(api)
    const decide = (body: Record<string, unknown>) =>
      api.post(`/admin/estimate-jobs/${t.jobId}/quality-check`, body, adminHeaders).catch((e) => e.response)

    // A credit above what the maker is owed is refused.
    expect((await decide({ result: "failed", outcome: "partial_credit", credit_amount: 20000 })).status).toBe(400)
    const credited = await decide({ result: "failed", outcome: "partial_credit", credit_amount: 1600, notes: "two pieces stained" })
    expect(credited.status).toBe(201)
    // The producer pays ₹8,000 for the work; the maker gets it less JYT's 15% (#2791).
    expect(credited.data.job).toMatchObject({ state: "checked", maker_owed: 6800, commission_bps: 1500, jyt_commission: 1200, payout_hold: { reason: "bill_not_paid" } })
    expect(credited.data.job.bill).toMatchObject({ due_now: { kind: "balance", amount: 3200 }, balance_on_hold: false })
    // The producer can't decide it again; nor can JYT.
    expect((await decide({ result: "passed" })).status).toBe(400)

    // The maker's drafted payout follows the credit.
    const submissions: any = t.container.resolve(PAYMENT_SUBMISSIONS_MODULE)
    const [draft] = await until(
      () => submissions.listPaymentSubmissions({ partner_id: t.maker.id }) as Promise<any[]>,
      (rows) => rows.length > 0 && Number(rows[0].total_amount) === 6800
    )
    expect(Number(draft.total_amount)).toBe(6800)

    // The producer opens the balance link … and JYT switches it off unused.
    const noLink = await api.post(`/admin/purchase-bills/${t.billId}/cancel-link`, { reason: "nothing open" }, adminHeaders).catch((e) => e.response)
    expect(noLink.status).toBe(400)
    const asked = await api.post(`/partners/purchase-bills/${t.billId}/pay`, {}, t.producer.headers)
    expect(asked.data.bill.due_now).toEqual({ kind: "balance", amount: 3200 })
    const paymentId = await pendingPaymentId(t.billId)
    const cancelled = await api.post(`/admin/purchase-bills/${t.billId}/cancel-link`, { reason: "producer will pay by bank" }, adminHeaders)
    expect(cancelled.data.cancelled.payment_id).toBe(paymentId)
    let bill = (await api.get(`/partners/purchase-bills/${t.billId}`, t.producer.headers)).data.bill
    expect(bill.pay_link).toBeNull()
    expect(bill.status).toBe("deposit_paid")

    // PayU did not confirm money on it: nothing is recorded.
    expect((await webhook(paymentId, payuNotPaid)).completed).toBe(false)
    expect((await api.get(`/partners/purchase-bills/${t.billId}`, t.producer.headers)).data.bill.paid).toBe(4800)
    // The producer paid it before PayU caught up: PayU confirms → recorded, once.
    await webhook(paymentId, payuPaid)
    await webhook(paymentId, payuPaid)
    bill = (await api.get(`/partners/purchase-bills/${t.billId}`, t.producer.headers)).data.bill
    expect(bill).toMatchObject({ status: "paid", paid: 8000, due_now: null, refund_due: 0 })

    // The maker's payout: checked and paid — approvable, but only at what is owed.
    await submissions.updatePaymentSubmissions({ id: draft.id, status: "Pending" })
    await api.post(
      `/admin/payments/partners/${t.maker.id}/methods`,
      { type: "bank_account", account_name: "Maker", account_number: "123456780", bank_name: "Test Bank", ifsc_code: "TEST0001235" },
      adminHeaders
    )
    const approve = (amount_override?: number) =>
      reviewPaymentSubmissionWorkflow(t.container)
        .run({ input: { submission_id: draft.id, action: "approve", reviewed_by: "test-admin", ...(amount_override ? { amount_override } : {}) } })
        .then(() => null)
        .catch((e: any) => String(e?.message ?? e))
    expect(await approve(9600)).toMatch(/owed ₹6800/)
    expect(await approve()).toBeNull()
    expect((await submissions.retrievePaymentSubmission(draft.id)).status).toBe("Approved")
  })

  it("#2767: the producer's job only follows the maker — no start/finish/complete on it, tracking instead", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)

    const producer = await login("producer-track")
    await makeProducer(producer.id)
    const maker = await login("maker-track")
    await rate(maker.id, { price_low: 500, setup_fee: 0 })
    const designId = await design(producer, "Tracked quilt")

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [maker.id], facets: FACETS },
      producer.headers
    )
    const request = created.data.estimate_request
    await api.post(`/partners/inquiries/${request.id}/submit`, { verdict: "can_make", unit_price: 500 }, maker.headers)
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
      { response_id: request.estimates[0].response_id },
      producer.headers
    )
    const billId = took.data.bill.id as string
    await webhook(await pendingPaymentId(billId), payuPaid)

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const [job] = await bills.listPurchaseBillJobs({ bill_id: billId })
    const makerRun = await runs.retrieveProductionRun(job.production_run_id)
    const parentId = makerRun.parent_run_id as string

    await api.post(`/partners/production-runs/${makerRun.id}/accept`, {}, maker.headers)
    expect((await runs.retrieveProductionRun(parentId)).status).toBe("in_progress")

    // The producer sees who makes it, the maker's step and the bill.
    const detail = await api.get(`/partners/production-runs/${parentId}`, producer.headers)
    expect(detail.data.estimate_job).toMatchObject({
      maker: { id: maker.id },
      maker_run: { id: makerRun.id, status: "in_progress" },
      bill: { id: billId, balance_on_hold: true },
    })
    expect(detail.data.estimate_job.maker.name).toBeTruthy()
    expect(detail.data.estimate_job.bill.paid).toBeGreaterThan(0)
    expect(detail.data.production_run.estimate_job).toBeTruthy()
    // Not the maker's payout or the check trail.
    expect(detail.data.estimate_job.payouts).toBeUndefined()
    expect(detail.data.estimate_job.checks).toBeUndefined()

    // The maker's own run carries no estimate_job (it isn't a parent).
    const makerView = await api.get(`/partners/production-runs/${makerRun.id}`, maker.headers)
    expect(makerView.data.estimate_job).toBeNull()

    // Start / finish / complete on the producer's run are refused.
    for (const action of ["start", "finish", "complete"]) {
      const r = await api
        .post(`/partners/production-runs/${parentId}/${action}`, action === "complete" ? { produced_quantity: 12 } : {}, producer.headers)
        .catch((e) => e.response)
      expect(r.status).toBe(400)
      expect(r.data.message).toMatch(/being made by the maker/)
    }
    const parent = await runs.retrieveProductionRun(parentId)
    expect(parent.started_at).toBeNull()

    // The maker's work still drives it: their completion completes the parent.
    await api.post(`/partners/production-runs/${makerRun.id}/start`, {}, maker.headers)
    await api.post(`/partners/production-runs/${makerRun.id}/finish`, {}, maker.headers)
    const done = await api.post(`/partners/production-runs/${makerRun.id}/complete`, { produced_quantity: 12 }, maker.headers)
    expect(done.data.production_run.status).toBe("completed")
    expect((await runs.retrieveProductionRun(parentId)).status).toBe("completed")
  })

  it("two accepts at once on one request make exactly one bill", async () => {
    const producer = await login("producer-race")
    await makeProducer(producer.id)
    const makerA = await login("maker-race-a")
    const makerB = await login("maker-race-b")
    await rate(makerA.id)
    await rate(makerB.id, { price_low: 800, setup_fee: 0 })
    const designId = await design(producer, "Raced shawl")
    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [makerA.id, makerB.id], facets: FACETS },
      producer.headers
    )
    const r = created.data.estimate_request
    await api.post(`/partners/inquiries/${r.id}/submit`, { verdict: "can_make", unit_price: 950 }, makerA.headers)
    await api.post(`/partners/inquiries/${r.id}/submit`, { verdict: "can_make", unit_price: 800 }, makerB.headers)
    const accept = (makerId: string) =>
      api
        .post(
          `/partners/designs/${designId}/estimate-requests/${r.id}/accept`,
          { response_id: r.estimates.find((e: any) => e.maker.id === makerId).response_id },
          producer.headers
        )
        .catch((e) => e.response)

    // A double click on one estimate, and a click on each of two — all at once.
    const results = await Promise.all([accept(makerA.id), accept(makerA.id), accept(makerB.id), accept(makerB.id)])
    const ok = results.filter((x) => x.status === 201)
    expect(ok).toHaveLength(1)
    for (const x of results.filter((x) => x.status !== 201)) {
      expect(x.data.message).toMatch(/already been accepted/)
    }
    const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    const jobs = await bills.listPurchaseBillJobs({ design_inquiry_id: r.id })
    expect(jobs).toHaveLength(1)
  })

  it("#2947: the producer fills in a bare request; the maker sees it; refused after a price, and never the technique or pieces", async () => {
    const producer = await login("producer-amend")
    await makeProducer(producer.id)
    const maker = await login("maker-amend")
    await rate(maker.id)
    const designId = await design(producer)

    const created = await api.post(
      `/partners/designs/${designId}/estimate-requests`,
      { maker_ids: [maker.id], facets: { technique: "hand_embroidery", quantity: 6 } },
      producer.headers
    )
    const id = created.data.estimate_request.id
    const amendUrl = `/partners/designs/${designId}/estimate-requests/${id}`

    const amended = await api.post(
      amendUrl,
      { material: "Matka silk", size: "3 M, 3 L", style_text: "Flowers around the neckline", note: "Photos to follow" },
      producer.headers
    )
    expect(amended.status).toBe(200)
    expect(amended.data.request.facets).toMatchObject({
      technique: "hand_embroidery", quantity: 6, material: "Matka silk", size: "3 M, 3 L", style_text: "Flowers around the neckline",
    })
    expect(amended.data.request.note).toBe("Photos to follow")
    expect(amended.data.notified).toBe(1)

    // The maker reads the new ask.
    const detail = await api.get(`/partners/inquiries/${id}`, maker.headers)
    expect(detail.data.inquiry.facets).toMatchObject({ material: "Matka silk", style_text: "Flowers around the neckline", quantity: 6 })

    // The technique and the number of pieces are not amendable; an empty change is refused.
    const technique = await api.post(amendUrl, { technique: "stitching" }, producer.headers).catch((e) => e.response)
    expect(technique.status).toBe(400)
    const pieces = await api.post(amendUrl, { quantity: 60 }, producer.headers).catch((e) => e.response)
    expect(pieces.status).toBe(400)
    const nothing = await api.post(amendUrl, {}, producer.headers).catch((e) => e.response)
    expect(nothing.status).toBe(400)

    // A photo that is not this design's own is refused.
    const stray = await api.post(amendUrl, { reference_media_ids: ["not-this-designs-photo"] }, producer.headers).catch((e) => e.response)
    expect(stray.status).toBe(400)

    // Not the maker's to change.
    const byMaker = await api.post(amendUrl, { material: "Polyester" }, maker.headers).catch((e) => e.response)
    expect(byMaker.status).toBeGreaterThanOrEqual(400)

    // Once the maker has sent a price, the ask is fixed.
    await api.post(`/partners/inquiries/${id}/submit`, { verdict: "can_make", unit_price: 900, lead_time_days: 10 }, maker.headers)
    const late = await api.post(amendUrl, { material: "Cotton" }, producer.headers).catch((e) => e.response)
    expect(late.status).toBe(400)
    expect(late.data.message).toMatch(/already sent a price/)
    const after = await api.get(`/partners/inquiries/${id}`, maker.headers)
    expect(after.data.inquiry.facets.material).toBe("Matka silk")
  })

  it("recipes: a signed-in partner lists them and reads one; unknown is 404; signed out is 401", async () => {
    const partner = await login("recipe-reader")
    const list = await api.get("/partners/recipes", partner.headers)
    expect(list.status).toBe(200)
    expect(list.data.count).toBeGreaterThanOrEqual(3)
    expect(list.data.recipes.map((r: any) => r.name)).toContain("get_a_design_made")
    // The list is the short form: no steps.
    expect(list.data.recipes[0].steps).toBeUndefined()

    const one = await api.get("/partners/recipes/get_a_design_made", partner.headers)
    expect(one.data.recipe.steps.map((s: any) => s.tool)).toEqual(
      expect.arrayContaining(["attach_jyt_material", "create_estimate_request", "accept_estimate"])
    )

    const missing = await api.get("/partners/recipes/no-such-recipe", partner.headers).catch((e) => e.response)
    expect(missing.status).toBe(404)
    const signedOut = await api.get("/partners/recipes").catch((e) => e.response)
    expect(signedOut.status).toBe(401)
  })

  it("refuses: not a producer, a closed maker, yourself, someone else's design", async () => {
    const producer = await login("producer2")
    const maker = await login("maker-open")
    await rate(maker.id)
    const closed = await login("maker-closed")
    await rate(closed.id)
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id: closed.id, accepts_partner_work: false })
    const designId = await design(producer)
    const ask = (body: Record<string, unknown>, who = producer, id = designId) =>
      api.post(`/partners/designs/${id}/estimate-requests`, { facets: FACETS, ...body }, who.headers).catch((e) => e.response)

    // Not on the producer plan yet.
    const noPlan = await ask({ maker_ids: [maker.id] })
    expect(noPlan.status).toBe(400)
    expect(noPlan.data.message).toMatch(/producer plan/)

    await makeProducer(producer.id)

    const toClosed = await ask({ maker_ids: [closed.id] })
    expect(toClosed.status).toBe(400)
    expect(toClosed.data.message).toMatch(/not taking work from other partners/)

    const toSelf = await ask({ maker_ids: [producer.id] })
    expect(toSelf.status).toBe(400)

    // Someone else's design.
    const other = await login("other-owner")
    const othersDesign = await design(other, "Not yours")
    const notOwner = await ask({ maker_ids: [maker.id] }, producer, othersDesign)
    expect(notOwner.status).toBe(400)

    // A reference image that is not this design's.
    const foreign = await ask({ maker_ids: [maker.id], reference_media_ids: ["file_not_this_design"] })
    expect(foreign.status).toBe(400)
    expect(foreign.data.message).toMatch(/this design's own photos/)

    // Nothing was created by any refusal.
    const list = await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)
    expect(list.data.count).toBe(0)

    // The valid request goes through.
    const ok = await ask({ maker_ids: [maker.id] })
    expect(ok.status).toBe(201)
  })
})
