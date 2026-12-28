/**
 * Founder, 2026-12-28: "Maybe test the partner run production run end to end."
 *
 * One journey per way a partner's production run is made, each walked from
 * the first click to the money, through the real HTTP routes:
 *
 *  A. A partner's OWN run (they make their own design): create → in progress →
 *     materials logged → finish → complete → cost summary. JYT pays nobody.
 *  B. Producer → maker (shared): design → estimate → accept → bill paid by
 *     PayU → the maker's run → made → the producer fails the check → the maker
 *     reworks → passed → pieces sent to the producer's warehouse → counted in →
 *     the maker's payout (whole — a maker job is held by the producer's check,
 *     not by the 15% retention) and the run's cost summary.
 *  B-house. The same with the bill WAIVED by JYT staff instead of paid.
 *  B2. Two stages: stitcher hands the pieces to the embroiderer, the
 *     embroiderer counts them in, makes them; both makers are paid for 6.
 *  C. The producer journey over the JYT link is in
 *     production-over-link-scenario.spec.ts (house + PayU) — not repeated here.
 *  B3 (swap a maker) waits for #3148; B4 (pieces lost in transit) is
 *     transit-loss-scenario.spec.ts.
 *
 * A service call is used only for what no route can do (PayU's answer, the
 * maker's stock location link) and each place says so.
 *
 * Bugs found here are NOT fixed here: each is an `it.todo` naming it, with its
 * repro kept as `it.skip` — the fixer removes `.skip` and it must pass.
 * (The two "runs get no steps" repros were flipped by #3155.)
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-run-end-to-end-scenario
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

type Who = { id: string; headers: { headers: Record<string, string> } }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const fail = (p: Promise<any>) => p.catch((e) => e.response)
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean, tries = 60): Promise<T> => {
    let v = await read()
    for (let i = 0; i < tries && !ok(v); i++) {
      await sleep(250)
      v = await read()
    }
    return v
  }

  let admin: any

  const login = async (tag: string): Promise<Who> => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `e2e-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: `e2e-${unique}`, admin: { email, first_name: "E", last_name: tag } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  /** SERVICE CALL — a warehouse linked to the partner (the onboarding step does the same link). */
  const warehouse = async (partnerId: string, name: string) => {
    const id = (await api.post("/admin/stock-locations", { name: `${name} ${partnerId.slice(-6)}` }, admin)).data.stock_location
      .id as string
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
    return id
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

  const rateCard = (partnerId: string, technique: string) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique,
        unit: "piece",
        price_low: 700,
        price_high: 1600,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

  /** SERVICE CALL — PayU's answer for the bill's pending payment (no test can pay PayU). */
  const payBill = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    expect(rows).toHaveLength(1)
    const out = await processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` },
      { verifyTransaction: (async (_t: any, _m: any, ref: any) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })) as any }
    )
    expect(out.completed).toBe(true)
  }

  const step = (runId: string, who: Who, name: string, body: any = {}) =>
    fail(api.post(`/partners/production-runs/${runId}/${name}`, body, who.headers))

  const readRun = async (runId: string, who: Who) => (await api.get(`/partners/production-runs/${runId}`, who.headers)).data.production_run

  /** The maker's payouts for a run, through the admin list: the pay-now one and the held one. */
  const payouts = async (partnerId: string, runId: string, wantHeld = false) => {
    let payNow: any = null
    let held: any[] = []
    for (let i = 0; i < 60; i++) {
      const list = (await api.get(`/admin/payment-submissions?partner_id=${partnerId}&limit=100`, admin)).data
        .payment_submissions as any[]
      payNow = list.find((s) => (s.items || []).some((it: any) => (it.production_run_ids || []).includes(runId))) ?? null
      held = list.filter((s) => s.hold_reason === "retention" && s.held_for_run_id === runId)
      const lines = (payNow?.items || []) as any[]
      const split = lines.some((it: any) => it.cost_breakdown?.retention)
      if (payNow && (!wantHeld || (held.length && split))) break
      await sleep(250)
    }
    return { payNow, held }
  }

  /** Producer + one maker per technique, each with a warehouse; a design and one estimate per stage. */
  const shop = async (label: string, stages: Array<{ technique: string; price: number }>) => {
    const producer = await login(`${label}-producer`)
    await producerPlan(producer.id)
    const home = await warehouse(producer.id, "Producer home")
    const makers: Who[] = []
    for (const s of stages) {
      const m = await login(`${label}-${s.technique}`)
      await rateCard(m.id, s.technique)
      await warehouse(m.id, `Maker ${s.technique}`)
      makers.push(m)
    }
    const designId = (
      await api.post("/partners/designs", { name: `Top ${label}`, description: "6 tops", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    const requests: any[] = []
    for (let i = 0; i < stages.length; i++) {
      const body: any = { maker_ids: [makers[i].id], facets: { technique: stages[i].technique, quantity: 6 } }
      if (i > 0) body.after_request_id = requests[i - 1].id
      const r = (await api.post(`/partners/designs/${designId}/estimate-requests`, body, producer.headers)).data.estimate_request
      const sub = await fail(api.post(`/partners/inquiries/${r.id}/submit`, { verdict: "can_make", unit_price: stages[i].price }, makers[i].headers))
      expect(sub.status).toBe(200)
      requests.push(r)
    }
    return { producer, home, makers, designId, requests }
  }

  const accept = async (s: { producer: Who; designId: string }, req: any) => {
    const r = await fail(
      api.post(
        `/partners/designs/${s.designId}/estimate-requests/${req.id}/accept`,
        { response_id: req.estimates[0].response_id, payment_mode: "full" },
        s.producer.headers
      )
    )
    expect([200, 201]).toContain(r.status)
    return r.data as { bill: { id: string } }
  }

  const jobFor = async (billId: string) => {
    const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
    const job = await until(
      async () => (await bills.listPurchaseBillJobs({ bill_id: billId }))[0],
      (j: any) => !!j?.production_run_id
    )
    expect(job?.production_run_id).toBeTruthy()
    return job as { id: string; production_run_id: string; amount: any }
  }

  const readJob = async (jobId: string) =>
    (await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs({ id: jobId }))[0]

  const checkTaskOpen = (jobId: string) =>
    until(
      () => readJob(jobId),
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )

  const makeSix = async (runId: string, maker: Who) => {
    for (const name of ["accept", "start", "finish"]) {
      const r = await step(runId, maker, name)
      expect([name, r.status]).toEqual([name, 200])
    }
    const done = await step(runId, maker, "complete", { produced_quantity: 6 })
    expect(done.status).toBe(200)
    expect(done.data.production_run.status).toBe("completed")
  }

  beforeAll(async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    admin = await getAuthHeaders(api)
  })

  /** JYT's Production steps, shaped like prod's rows (2026-12-28). */
  const seedJytSteps = async () => {
    const svc: any = getContainer().resolve(TASKS_MODULE)
    const [prod] = await svc.createTaskCategories([{ name: "Production" }])
    for (const name of ["Pattern Cutting", "Stitching", "Finishing", "Quality Check"]) {
      await svc.createTaskTemplates({ name, description: name, category_id: prod.id, metadata: { type: "default" } })
    }
    await svc.createTaskTemplates({ name: "JYT Quality Check", description: "JYT staff", category_id: prod.id, done_by: "jyt" })
  }

  describe("A. a partner makes their own design", () => {
    it("create → in progress → materials logged → finish → complete → cost summary; JYT owes nobody for it", async () => {
      const maker = await login("own")
      await warehouse(maker.id, "Own studio")
      const designId = (
        await api.post("/partners/designs", { name: "Own scarf", description: "10 scarves", design_type: "Original", priority: "High" }, maker.headers)
      ).data.design.id as string

      // Outsourcing through a run is retired — refused with a pointer to estimates.
      const outsourced = await fail(
        api.post(`/partners/designs/${designId}/production-runs`, { quantity: 10, execution_mode: "outsourced" }, maker.headers)
      )
      expect(outsourced.status).toBe(400)

      const created = await fail(api.post(`/partners/designs/${designId}/production-runs`, { quantity: 10 }, maker.headers))
      expect(created.status).toBe(201)
      const runId = created.data.production_run.id as string
      expect(created.data.production_run).toMatchObject({ status: "in_progress", partner_id: maker.id, quantity: 10 })

      // Another partner cannot see or move it.
      const stranger = await login("own-stranger")
      expect((await fail(api.get(`/partners/production-runs/${runId}`, stranger.headers))).status).toBe(404)
      expect((await step(runId, stranger, "complete", { produced_quantity: 10 })).status).toBeGreaterThanOrEqual(400)

      // Materials used: 5 m at ₹200.
      const inv = (await api.post("/admin/inventory-items", { title: `E2E silk ${Date.now()}` }, admin)).data.inventory_item.id
      const log = await fail(
        api.post(
          `/partners/production-runs/${runId}/consumption-logs`,
          { inventoryItemId: inv, consumptionType: "production", quantity: 5, unitCost: 200, unitOfMeasure: "Meter" },
          maker.headers
        )
      )
      expect([200, 201]).toContain(log.status)

      // Created "in progress" but not yet started: the maker presses start, then finish.
      expect((await step(runId, maker, "start")).status).toBe(200)
      expect((await step(runId, maker, "finish")).status).toBe(200)
      // 10 ordered: 9 good, 1 rejected — every piece has to be accounted for.
      const short = await step(runId, maker, "complete", { produced_quantity: 9 })
      expect(short.status).toBe(400)
      expect(short.data.message).toMatch(/1 unaccounted for/)
      const done = await step(runId, maker, "complete", { produced_quantity: 9, rejected_quantity: 1 })
      expect(done.status).toBe(200)
      expect(done.data.production_run).toMatchObject({ status: "completed", produced_quantity: 9 })
      // A second complete changes nothing.
      const again = await step(runId, maker, "complete", { produced_quantity: 12 })
      expect((await readRun(runId, maker)).produced_quantity).toBe(9)
      expect([200, 400]).toContain(again.status)

      const cs = (await api.get(`/partners/production-runs/${runId}/cost-summary`, maker.headers)).data.cost_summary
      expect(cs.production_run_id).toBe(runId)
      expect(cs.material.total).toBe(1000)
      expect(cs.produced_quantity).toBe(9)

      // Their own run is not JYT's to pay: no payout, nothing on the payable list.
      await sleep(1500)
      const list = (await api.get(`/admin/payment-submissions?partner_id=${maker.id}&limit=100`, admin)).data.payment_submissions as any[]
      expect(list.filter((s) => (s.items || []).some((it: any) => (it.production_run_ids || []).includes(runId)))).toHaveLength(0)
      const payable = (await api.get(`/admin/payment-submissions/payable-runs?partner_id=${maker.id}`, admin)).data.payable_runs as any[]
      expect(payable.filter((r) => r.run_id === runId && Number(r.billable_remaining ?? r.amount ?? 0) > 0)).toHaveLength(0)
    })

    // Fixed by #3155: a partner's own run gets JYT's default steps.
    it("a partner's own run carries its steps (JYT's defaults, JYT Quality Check last) when it starts", async () => {
      await seedJytSteps()
      const maker = await login("own-tasks")
      const designId = (
        await api.post("/partners/designs", { name: "Own tasks", description: "x", design_type: "Original", priority: "High" }, maker.headers)
      ).data.design.id as string
      const runId = (await api.post(`/partners/designs/${designId}/production-runs`, { quantity: 2 }, maker.headers)).data.production_run.id
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "production_runs", fields: ["id", "tasks.id", "tasks.title"], filters: { id: runId } })
      expect((data[0]?.tasks ?? []).map((t: any) => t.title).sort()).toEqual(
        [`production-run-${runId}`, "Finishing", "JYT Quality Check", "Pattern Cutting", "Quality Check", "Stitching"].sort()
      )
    })
  })

  describe("B. producer → maker, one stage", () => {
    it("estimate → PayU → made → check failed → rework → passed → sent home → counted in → one payout (no 15% hold on a maker job) → cost summary", async () => {
      const s = await shop("b", [{ technique: "stitching", price: 800 }])
      const [maker] = s.makers
      const { bill } = await accept(s, s.requests[0])

      // Before the bill is paid the maker has no run to start.
      const bills: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const before = await bills.listPurchaseBillJobs({ bill_id: bill.id })
      expect(before.every((j: any) => !j.production_run_id || j.status !== "sent")).toBe(true)

      await payBill(bill.id)
      const job = await jobFor(bill.id)
      expect(Number(job.amount)).toBe(4800)
      const runId = job.production_run_id
      const run0 = await readRun(runId, maker)
      expect(run0.partner_id).toBe(maker.id)
      expect(["sent_to_partner", "approved"]).toContain(run0.status)

      // The producer can read the run; a stranger cannot.
      const stranger = await login("b-stranger")
      expect((await fail(api.get(`/partners/production-runs/${runId}`, stranger.headers))).status).toBe(404)
      // Only the maker drives it.
      expect((await step(runId, s.producer, "accept")).status).toBeGreaterThanOrEqual(400)

      await makeSix(runId, maker)

      // The producer's check task opens once the run completes.
      const opened = await checkTaskOpen(job.id)
      expect(opened.quality_check_task_id).toBeTruthy()

      // Failed: the maker reworks the same pieces.
      const failed = await fail(
        api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "failed", notes: "hems uneven" }, s.producer.headers)
      )
      expect(failed.status).toBe(201)
      expect(failed.data.check).toMatchObject({ outcome: "rework", reworks_used: 1 })
      const reworking = await readJob(job.id)
      expect(reworking.rework_task_id).toBeTruthy()
      const reworked = await fail(api.post(`/partners/assigned-tasks/${reworking.rework_task_id}/finish`, {}, maker.headers))
      expect(reworked.status).toBe(200)

      // Passed on the second look.
      const second = await checkTaskOpen(job.id)
      expect(second.quality_check_task_id).not.toBe(opened.quality_check_task_id)
      const passed = await fail(api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" }, s.producer.headers))
      expect(passed.status).toBe(201)
      expect((await readJob(job.id)).quality_checked_at).toBeTruthy()

      // Pieces go to the producer's own warehouse and are counted in once.
      const set = await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: s.home }, s.producer.headers))
      expect(set.status).toBe(200)
      expect(set.data).toMatchObject({ send_to_kind: "location", send_to_location_id: s.home })
      const sent = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 6, reason: "stock" }, maker.headers))
      expect(sent.status).toBe(200)
      const transferId = sent.data.goods_transfer.transfer_id as string
      // Seven of six cannot be counted in.
      const seven = await fail(
        api.post(`/partners/production-runs/${runId}/transfers/${transferId}/receive`, { received_quantity: 7 }, s.producer.headers)
      )
      expect(seven.status).toBeGreaterThanOrEqual(400)
      const got = await fail(
        api.post(`/partners/production-runs/${runId}/transfers/${transferId}/receive`, { received_quantity: 6 }, s.producer.headers)
      )
      expect(got.status).toBe(200)
      const twice = await fail(
        api.post(`/partners/production-runs/${runId}/transfers/${transferId}/receive`, { received_quantity: 6 }, s.producer.headers)
      )
      expect([200, 400]).toContain(twice.status)

      // The maker: ₹4,800 less JYT's 15% = ₹4,080; 15% of that held until quality is known.
      const { payNow, held } = await payouts(maker.id, runId)
      expect(payNow).toBeTruthy()
      // A maker job is NOT held 15%: the producer's own check already held it (#2753,
      // `retentionAppliesToRun`). One payout, the whole ₹4,080.
      expect(held).toHaveLength(0)
      expect(Number(payNow.total_amount)).toBe(4080)
      expect(payNow.items).toHaveLength(1)
      expect(Number(payNow.items[0].quantity)).toBe(6)
      // One claim on the run: nothing left to bill.
      const row = ((await api.get(`/admin/payment-submissions/payable-runs?partner_id=${maker.id}`, admin)).data.payable_runs as any[]).find(
        (r) => r.run_id === runId
      )
      if (row) expect(row.billable_remaining).toBe(0)

      // The maker's cost summary: a job is a TOTAL price (₹4,080 for 6), so ₹680 a piece made.
      const cs = (await api.get(`/partners/production-runs/${runId}/cost-summary`, maker.headers)).data.cost_summary
      expect(cs.produced_quantity).toBe(6)
      expect(cs.partner.total).toBe(4080)
      expect(cs.cost_per_unit).toBe(680)
    })

    // Fixed by #3155: the maker's run gets the stitching defaults.
    it("a maker's run from an accepted, paid estimate carries its steps", async () => {
      await seedJytSteps()
      const s = await shop("btasks", [{ technique: "stitching", price: 800 }])
      const { bill } = await accept(s, s.requests[0])
      await payBill(bill.id)
      const job = await jobFor(bill.id)
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "production_runs", fields: ["id", "tasks.id", "tasks.title"], filters: { id: job.production_run_id } })
      expect((data[0]?.tasks ?? []).map((t: any) => t.title).sort()).toEqual(
        [`production-run-${job.production_run_id}`, "Finishing", "JYT Quality Check", "Pattern Cutting", "Quality Check", "Stitching"].sort()
      )
    })

    it("house: JYT staff waive the bill instead of PayU — the maker still gets the job and is paid the same", async () => {
      const s = await shop("bh", [{ technique: "stitching", price: 800 }])
      const [maker] = s.makers
      const { bill } = await accept(s, s.requests[0])
      const waived = await fail(api.post(`/admin/purchase-bills/${bill.id}/waive`, { reason: "house store — e2e" }, admin))
      expect([200, 201]).toContain(waived.status)
      const job = await jobFor(bill.id)
      const payments = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: bill.id })
      expect(payments.filter((p: any) => p.status === "pending")).toHaveLength(0)
      expect(payments.some((p: any) => p.status === "waived")).toBe(true)

      await makeSix(job.production_run_id, maker)
      await checkTaskOpen(job.id)
      expect((await fail(api.post(`/partners/estimate-jobs/${job.id}/quality-check`, { result: "passed" }, s.producer.headers))).status).toBe(201)
      const { payNow, held } = await payouts(maker.id, job.production_run_id)
      expect([Number(payNow.total_amount), held.length]).toEqual([4080, 0])
    })
  })

  describe("B2. two stages", () => {
    it("stitcher hands 6 to the embroiderer, who counts them in and makes them; both are paid for 6", async () => {
      const s = await shop("b2", [
        { technique: "stitching", price: 800 },
        { technique: "hand_embroidery", price: 1500 },
      ])
      const [stitcher, embroiderer] = s.makers
      const a1 = await accept(s, s.requests[0])
      await payBill(a1.bill.id)
      const a2 = await accept(s, s.requests[1])
      await payBill(a2.bill.id)
      const jobA = await jobFor(a1.bill.id)
      const jobB = await jobFor(a2.bill.id)

      // The second stage waits for the first's pieces.
      const stageB = (await api.get(`/partners/production-runs/${jobB.production_run_id}/stage`, embroiderer.headers)).data
      expect(stageB).toBeTruthy()

      await makeSix(jobA.production_run_id, stitcher)
      const handed = await fail(
        api.post(`/partners/production-runs/${jobA.production_run_id}/stage/handover`, { notes: "6 tops" }, stitcher.headers)
      )
      expect(handed.status).toBe(201)
      const transferId = handed.data.handover.transfer_id as string
      // Only the next maker counts them in.
      expect(
        (
          await fail(
            api.post(`/partners/production-runs/${jobB.production_run_id}/stage/receive`, { transfer_id: transferId, received_quantity: 6 }, stitcher.headers)
          )
        ).status
      ).toBeGreaterThanOrEqual(400)
      const got = await fail(
        api.post(`/partners/production-runs/${jobB.production_run_id}/stage/receive`, { transfer_id: transferId, received_quantity: 6 }, embroiderer.headers)
      )
      expect(got.status).toBe(200)
      expect(got.data.received).toMatchObject({ received_quantity: 6, shortfall: 0 })

      await makeSix(jobB.production_run_id, embroiderer)

      const a = await payouts(stitcher.id, jobA.production_run_id)
      expect([Number(a.payNow.total_amount), a.held.length]).toEqual([4080, 0])
      const b = await payouts(embroiderer.id, jobB.production_run_id)
      // 6 × ₹1,500 = ₹9,000 less 15% = ₹7,650.
      expect([Number(b.payNow.total_amount), b.held.length]).toEqual([7650, 0])

      // The run of stage A reads 6 handed, 6 arrived.
      const runs: any = getContainer().resolve("production_runs")
      const runA = await runs.retrieveProductionRun(jobA.production_run_id)
      expect([runA.handed_over_quantity, runA.arrived_quantity]).toEqual([6, 6])
    })
  })
})
