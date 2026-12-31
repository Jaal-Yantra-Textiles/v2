/**
 * Founder 2026-12-28 — partner runs get their steps (tasks).
 *
 * Builder side: a maker's estimate job, a later stage and a partner's own run
 * each get steps from the SAME task creator as admin dispatch — the producer's
 * pick, else JYT's defaults by technique. Partners keep their own templates on
 * shared stores (partner API) and dedicated stores (the link).
 *
 * Adversarial side (each asserts what SHOULD happen):
 *  - another partner's template id is refused (accept, own run, admin add-steps);
 *  - a partner cannot edit or delete JYT's templates, nor read another's;
 *  - a repeat (PayU's second webhook, a re-run attach, admin add-steps again)
 *    makes no duplicate tasks;
 *  - a later stage gets steps while it waits;
 *  - a link template create with a reused reference and another body is 409;
 *  - a partner's template named like JYT's never makes admin dispatch ambiguous.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/partner-run-steps-scenario.spec.ts
 */
import { generateKeyPairSync } from "node:crypto"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { __resetLinkJtis, linkRequest } from "../../src/lib/jyt-link"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { startBillJobs } from "../../src/workflows/design-inquiries/start-estimate-job"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { attachProductionRunTasksWorkflow } from "../../src/workflows/production-runs/attach-production-run-tasks"
import { sendProductionRunToProductionWorkflow } from "../../src/workflows/production-runs/send-production-run-to-production"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

const ENV_KEYS = ["JYT_INSTANCE_PROFILE", "JYT_DEDICATED_INSTANCES", "JYT_LINK_PRIVATE_KEY", "JYT_INSTANCE_AUDIENCE", "JYT_LINK_PARTNER_ID", "JYT_LINK_URL"] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `steps-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: `steps-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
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

  const rate = (partnerId: string, technique: string) =>
    createCapabilityRateWorkflow(getContainer()).run({
      input: {
        partner_id: partnerId,
        technique,
        unit: "piece",
        price_low: 1000,
        price_high: 1500,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })

  const warehouse = async (partnerId: string, name: string) => {
    const loc = await (getContainer().resolve(Modules.STOCK_LOCATION) as any).createStockLocations({ name: `${name} ${partnerId.slice(-6)}` })
    const l: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    await l.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } }])
    return loc.id as string
  }

  const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
  const payBill = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    expect(rows).toHaveLength(1)
    const out = await processPayuLinkWebhook(
      getContainer(),
      { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` },
      { verifyTransaction: payuPaid as any }
    )
    expect(out.completed).toBe(true)
  }

  /** JYT's templates, shaped like PROD's rows: "Stitching" in two categories, no workflow_type on them. */
  const seedJytTemplates = async () => {
    const svc: any = getContainer().resolve(TASKS_MODULE)
    const [pre, prod] = await svc.createTaskCategories([{ name: "Pre Production" }, { name: "Production" }])
    const mk = (name: string, category_id: string) =>
      svc.createTaskTemplates({ name, description: name, category_id, metadata: { type: "default" } })
    return {
      pc: (await mk("Pattern Cutting", prod.id)).id as string,
      st_pre: (await mk("Stitching", pre.id)).id as string,
      st: (await mk("Stitching", prod.id)).id as string,
      qc: (await mk("Quality Check", prod.id)).id as string,
      fin: (await mk("Finishing", prod.id)).id as string,
      emb_pre: (await mk("Embroidery and Painting", pre.id)).id as string,
      emb: (await mk("Embroidery", prod.id)).id as string,
      jyt_qc: (
        await svc.createTaskTemplates({ name: "JYT Quality Check", description: "checked by JYT staff", category_id: prod.id, done_by: "jyt" })
      ).id as string,
    }
  }

  /** The run's production-run tasks: parent + children, as dispatch makes them. */
  const stepsOf = async (runId: string) => {
    const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "production_runs",
      fields: ["id", "status", "dispatched_template_ids", "tasks.id", "tasks.title", "tasks.metadata", "tasks.parent_task_id"],
      filters: { id: runId },
    })
    const run = data[0]
    const tasks: any[] = (run?.tasks ?? []).filter((t: any) => t?.metadata?.workflow_type === "production_run")
    const parent = tasks.filter((t) => t.title === `production-run-${runId}`)
    const children = tasks.filter((t) => t.title !== `production-run-${runId}`)
    return {
      status: run?.status,
      template_ids: run?.dispatched_template_ids ?? null,
      parents: parent.length,
      child_template_ids: children.map((c) => c.metadata?.template_id).sort(),
      children,
    }
  }

  /** Producer + maker + design + estimate request → the maker prices it. */
  const upToEstimate = async (technique = "stitching") => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    const producer = await login("producer")
    await makeProducer(producer.id)
    const maker = await login("maker")
    await rate(maker.id, technique)
    await warehouse(producer.id, "Producer")
    await warehouse(maker.id, "Maker")
    const designId = (
      await api.post("/partners/designs", { name: "Oshen top", description: "silk", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    const req = (
      await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [maker.id], facets: { technique, quantity: 4 } }, producer.headers)
    ).data.estimate_request
    await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 900 }, maker.headers)
    const view = (await api.get(`/partners/designs/${designId}/estimate-requests`, producer.headers)).data
    const request = (view.estimate_requests ?? []).find((r: any) => r.id === req.id) ?? req
    return { producer, maker, designId, request }
  }

  const accept = (w: any, extra: Record<string, unknown> = {}) =>
    fail(
      api.post(
        `/partners/designs/${w.designId}/estimate-requests/${w.request.id}/accept`,
        { response_id: w.request.estimates[0].response_id, payment_mode: "full", ...extra },
        w.producer.headers
      )
    )

  const makerRunOf = async (billId: string) => {
    const [job] = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs({ bill_id: billId })
    return job
  }

  // ─── Builder ───────────────────────────────────────────────────────────────

  it("a maker's job with no pick gets JYT's stitching defaults, same shape as dispatch; status untouched; PayU twice makes no duplicates", async () => {
    const t = await seedJytTemplates()
    const w = await upToEstimate()
    const a = await accept(w)
    expect(a.status).toBe(201)
    await payBill(a.data.bill.id)
    const job = await makerRunOf(a.data.bill.id)
    expect(job.production_run_id).toBeTruthy()

    const steps = await stepsOf(job.production_run_id)
    expect(steps.status).toBe("sent_to_partner")
    expect(steps.template_ids).toEqual([t.pc, t.st, t.fin, t.qc, t.jyt_qc]) // Production's Stitching, never Pre Production's; JYT's check last
    expect(steps.parents).toBe(1)
    expect(steps.child_template_ids).toEqual([t.pc, t.st, t.fin, t.qc, t.jyt_qc].sort())
    for (const c of steps.children) {
      expect(c.metadata).toMatchObject({ production_run_id: job.production_run_id, partner_id: w.maker.id, workflow_type: "production_run" })
    }

    // PayU's webhook comes twice: the job is claimed once, so no second set of steps.
    await startBillJobs(getContainer(), a.data.bill.id)
    // And a direct re-run of the attach leaves it alone.
    const again = await attachProductionRunTasksWorkflow(getContainer()).run({ input: { production_run_id: job.production_run_id } })
    expect(again.result.skipped).toBe("already has steps")
    const after = await stepsOf(job.production_run_id)
    expect(after.parents).toBe(1)
    expect(after.children).toHaveLength(5)
  })

  it("the producer picks steps (their own + JYT's) when accepting; the maker's run gets exactly those, in order", async () => {
    const t = await seedJytTemplates()
    const w = await upToEstimate()
    const own = await api.post("/partners/task-templates", { name: "Hand finishing", description: "buttons by hand" }, w.producer.headers)
    expect(own.status).toBe(201)
    expect(own.data.task_template).toMatchObject({ owner: "partner", editable: true })

    const a = await accept(w, { task_template_ids: [own.data.task_template.id, t.qc] })
    expect(a.status).toBe(201)
    await payBill(a.data.bill.id)
    const job = await makerRunOf(a.data.bill.id)
    expect(job.task_template_ids).toEqual([own.data.task_template.id, t.qc])
    const steps = await stepsOf(job.production_run_id)
    // A pick without JYT's check still gets it, last — the server adds it.
    expect(steps.template_ids).toEqual([own.data.task_template.id, t.qc, t.jyt_qc])
    expect(steps.children.map((c: any) => c.title).sort()).toEqual(["Hand finishing", "JYT Quality Check", "Quality Check"])
  })

  it("a swapped-in maker's run carries on the stalled maker's steps, JYT's check last", async () => {
    const t = await seedJytTemplates()
    const w = await upToEstimate()
    const own = await api.post("/partners/task-templates", { name: "Hand finishing", description: "buttons by hand" }, w.producer.headers)
    const a = await accept(w, { task_template_ids: [own.data.task_template.id, t.qc] })
    await payBill(a.data.bill.id)
    const job = await makerRunOf(a.data.bill.id)
    const oldRunId = job.production_run_id as string
    // A run made before JYT's check existed: its recorded steps have no JYT check.
    const runs: any = getContainer().resolve("production_runs")
    await runs.updateProductionRuns({ id: oldRunId, dispatched_template_ids: [own.data.task_template.id, t.qc] })
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(`update production_runs set updated_at = now() - interval '11 days' where id = ?`, [oldRunId])

    const maker2 = await login("maker2")
    const swapped = await fail(
      api.post(`/partners/production-runs/${oldRunId}/swap-maker`, { new_maker_id: maker2.id, reason: "No progress for weeks" }, w.producer.headers)
    )
    expect(swapped.status).toBe(200)
    const newRunId = swapped.data.swap.new_run_id as string

    const steps = await stepsOf(newRunId)
    expect(steps.status).toBe("sent_to_partner")
    expect(steps.template_ids).toEqual([own.data.task_template.id, t.qc, t.jyt_qc])
    expect(steps.parents).toBe(1)
    expect(steps.children.map((c: any) => c.title).sort()).toEqual(["Hand finishing", "JYT Quality Check", "Quality Check"])
    for (const c of steps.children) {
      expect(c.metadata).toMatchObject({ production_run_id: newRunId, partner_id: maker2.id })
    }
  })

  it("an embroidery job gets the embroidery defaults", async () => {
    const t = await seedJytTemplates()
    const w = await upToEstimate("hand_embroidery")
    const a = await accept(w)
    expect(a.status).toBe(201)
    await payBill(a.data.bill.id)
    const job = await makerRunOf(a.data.bill.id)
    expect((await stepsOf(job.production_run_id)).template_ids).toEqual([t.emb, t.fin, t.qc, t.jyt_qc]) // never Pre Production's
  })

  it("a partner's own run gets the defaults, or their pick; another partner's template is refused before any run exists", async () => {
    const t = await seedJytTemplates()
    const me = await login("own")
    const other = await login("other")
    const designId = (
      await api.post("/partners/designs", { name: "Own top", description: "own", design_type: "Original", priority: "High" }, me.headers)
    ).data.design.id as string

    const plain = await api.post(`/partners/designs/${designId}/production-runs`, { quantity: 2 }, me.headers)
    expect(plain.status).toBe(201)
    expect(plain.data.steps_error).toBeNull()
    const s1 = await stepsOf(plain.data.production_run.id)
    expect(s1.status).toBe("in_progress")
    expect(s1.template_ids).toEqual([t.pc, t.st, t.fin, t.qc, t.jyt_qc])

    const theirs = (await api.post("/partners/task-templates", { name: "Secret step" }, other.headers)).data.task_template
    const runsBefore = await (getContainer().resolve("production_runs") as any).listProductionRuns({ design_id: designId })
    const refused = await fail(
      api.post(`/partners/designs/${designId}/production-runs`, { quantity: 1, task_template_ids: [theirs.id] }, me.headers)
    )
    expect(refused.status).toBe(404)
    const runsAfter = await (getContainer().resolve("production_runs") as any).listProductionRuns({ design_id: designId })
    expect(runsAfter).toHaveLength(runsBefore.length)

    const picked = await api.post(`/partners/designs/${designId}/production-runs`, { quantity: 1, task_template_ids: [t.qc] }, me.headers)
    expect((await stepsOf(picked.data.production_run.id)).template_ids).toEqual([t.qc, t.jyt_qc])

    // Included by them: exactly once, and still last.
    const withIt = await api.post(`/partners/designs/${designId}/production-runs`, { quantity: 1, task_template_ids: [t.jyt_qc, t.qc] }, me.headers)
    const w = await stepsOf(withIt.data.production_run.id)
    expect(w.template_ids).toEqual([t.qc, t.jyt_qc])
    expect(w.children.filter((c: any) => c.metadata?.template_id === t.jyt_qc)).toHaveLength(1)
  })

  it("a later stage (embroidery after stitching) gets its steps while it waits at approved", async () => {
    const t = await seedJytTemplates()
    const w = await upToEstimate()
    const embroiderer = await login("embroiderer")
    await rate(embroiderer.id, "hand_embroidery")
    await warehouse(embroiderer.id, "Embroiderer")
    const a1 = await accept(w)
    expect(a1.status).toBe(201)
    await payBill(a1.data.bill.id)

    const r2 = (
      await api.post(
        `/partners/designs/${w.designId}/estimate-requests`,
        { maker_ids: [embroiderer.id], facets: { technique: "hand_embroidery", quantity: 4 }, after_request_id: w.request.id },
        w.producer.headers
      )
    ).data.estimate_request
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1500 }, embroiderer.headers)
    const view = (await api.get(`/partners/designs/${w.designId}/estimate-requests`, w.producer.headers)).data
    const req2 = (view.estimate_requests ?? []).find((r: any) => r.id === r2.id) ?? r2
    const a2 = await fail(
      api.post(
        `/partners/designs/${w.designId}/estimate-requests/${r2.id}/accept`,
        { response_id: req2.estimates[0].response_id, payment_mode: "full" },
        w.producer.headers
      )
    )
    expect(a2.status).toBe(201)
    await payBill(a2.data.bill.id)
    const jobB = await makerRunOf(a2.data.bill.id)
    const steps = await stepsOf(jobB.production_run_id)
    expect(steps.status).toBe("approved")
    expect(steps.template_ids).toEqual([t.emb, t.fin, t.qc, t.jyt_qc])
    expect(steps.children).toHaveLength(4)
  })

  // ─── Adversarial ──────────────────────────────────────────────────────────

  it("accepting with ANOTHER partner's template id is refused, and nothing is billed", async () => {
    await seedJytTemplates()
    const w = await upToEstimate()
    const other = await login("snoop")
    const theirs = (await api.post("/partners/task-templates", { name: "Their step" }, other.headers)).data.task_template
    const a = await accept(w, { task_template_ids: [theirs.id] })
    expect(a.status).toBe(404)
    const bills = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBills({ buyer_partner_id: w.producer.id })
    expect(bills).toHaveLength(0)
    // The estimate is still open to accept.
    expect((await accept(w)).status).toBe(201)
  })

  it("a partner cannot edit or delete JYT's templates, cannot see another partner's, and sees JYT's + their own in the list", async () => {
    const t = await seedJytTemplates()
    const me = await login("me")
    const other = await login("other")
    const theirs = (await api.post("/partners/task-templates", { name: "Their step" }, other.headers)).data.task_template
    const mine = (await api.post("/partners/task-templates", { name: "My step" }, me.headers)).data.task_template

    const editJyt = await fail(api.post(`/partners/task-templates/${t.qc}`, { name: "Hacked" }, me.headers))
    expect(editJyt.status).toBe(400)
    const delJyt = await fail(api.delete(`/partners/task-templates/${t.qc}`, me.headers))
    expect(delJyt.status).toBe(400)
    const svc: any = getContainer().resolve(TASKS_MODULE)
    expect((await svc.retrieveTaskTemplate(t.qc)).name).toBe("Quality Check")

    expect((await fail(api.get(`/partners/task-templates/${theirs.id}`, me.headers))).status).toBe(404)
    expect((await fail(api.post(`/partners/task-templates/${theirs.id}`, { name: "Mine now" }, me.headers))).status).toBe(404)
    expect((await fail(api.delete(`/partners/task-templates/${theirs.id}`, me.headers))).status).toBe(404)
    expect((await svc.retrieveTaskTemplate(theirs.id)).name).toBe("Their step")

    const list = (await api.get("/partners/task-templates", me.headers)).data.task_templates as any[]
    const ids = list.map((x) => x.id)
    expect(ids).toEqual(expect.arrayContaining([t.qc, mine.id]))
    expect(ids).not.toContain(theirs.id)
    expect(list.find((x) => x.id === t.qc)).toMatchObject({ owner: "jyt", editable: false })

    // A body cannot claim another owner.
    const sneaky = await fail(api.post("/partners/task-templates", { name: "x", owner_partner_id: other.id }, me.headers))
    expect(sneaky.status).toBe(400)

    // Own template: edit and delete work.
    expect((await api.post(`/partners/task-templates/${mine.id}`, { name: "My step v2" }, me.headers)).data.task_template.name).toBe("My step v2")
    expect((await api.delete(`/partners/task-templates/${mine.id}`, me.headers)).data.deleted).toBe(true)
  })

  it("a partner's template named 'Quality Check' never makes admin dispatch by name ambiguous", async () => {
    const t = await seedJytTemplates()
    const maker = await login("maker")
    await api.post("/partners/task-templates", { name: "Quality Check" }, maker.headers)
    const designId = (
      await api.post("/partners/designs", { name: "Admin top", description: "x", design_type: "Original", priority: "High" }, maker.headers)
    ).data.design.id as string
    const runs: any = getContainer().resolve("production_runs")
    const run = await runs.createProductionRuns({
      design_id: designId,
      partner_id: maker.id,
      status: "approved",
      quantity: 1,
      snapshot: {},
      captured_at: new Date(),
      run_type: "production",
    })
    const out = await sendProductionRunToProductionWorkflow(getContainer()).run({
      input: { production_run_id: run.id, template_names: ["Pattern Cutting", "Quality Check"] },
      throwOnError: false,
    })
    expect(out.errors ?? []).toEqual([])
    expect((await runs.retrieveProductionRun(run.id)).dispatched_template_ids).toEqual([t.pc, t.qc])
  })

  it("admin add-steps: a sent run with none gets them (status unchanged); again = already; different = 409; another partner's template = 404; a run waiting for dispatch is refused", async () => {
    const t = await seedJytTemplates()
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    const maker = await login("maker")
    const other = await login("other")
    const theirs = (await api.post("/partners/task-templates", { name: "Their step" }, other.headers)).data.task_template
    const runs: any = getContainer().resolve("production_runs")
    const mk = (status: string, metadata: any = { source: "partner.estimate_accepted" }) =>
      runs.createProductionRuns({ partner_id: maker.id, status, quantity: 1, snapshot: {}, captured_at: new Date(), run_type: "production", role: "maker", metadata })
    const sent = await mk("sent_to_partner")

    const bad = await fail(api.post(`/admin/production-runs/${sent.id}/add-steps`, { template_ids: [theirs.id] }, admin))
    expect(bad.status).toBe(404)
    expect((await stepsOf(sent.id)).children).toHaveLength(0)

    const first = await api.post(`/admin/production-runs/${sent.id}/add-steps`, {}, admin)
    expect(first.status).toBe(201)
    expect(first.data.template_ids).toEqual([t.pc, t.st, t.fin, t.qc, t.jyt_qc])
    const s = await stepsOf(sent.id)
    expect(s.status).toBe("sent_to_partner")
    expect(s.children).toHaveLength(5)

    const again = await api.post(`/admin/production-runs/${sent.id}/add-steps`, {}, admin)
    expect(again.status).toBe(200)
    expect(again.data.already).toBe(true)
    const different = await fail(api.post(`/admin/production-runs/${sent.id}/add-steps`, { template_ids: [t.qc] }, admin))
    expect(different.status).toBe(409)
    expect((await stepsOf(sent.id)).children).toHaveLength(5)

    // Two at once: one set of steps.
    const twin = await mk("in_progress")
    await Promise.all([
      fail(api.post(`/admin/production-runs/${twin.id}/add-steps`, {}, admin)),
      fail(api.post(`/admin/production-runs/${twin.id}/add-steps`, {}, admin)),
    ])
    const tw = await stepsOf(twin.id)
    expect(tw.parents).toBe(1)
    expect(tw.children).toHaveLength(5)

    // Waiting for admin dispatch: dispatch makes its steps; adding here would double them.
    const waiting = await mk("approved", { source: "admin.designs.manual" })
    expect((await fail(api.post(`/admin/production-runs/${waiting.id}/add-steps`, {}, admin))).status).toBe(400)
    const done = await mk("completed")
    expect((await fail(api.post(`/admin/production-runs/${done.id}/add-steps`, {}, admin))).status).toBe(400)
  })

  // Prod 2026-12-29: picked Cutting, Stitching, Finishing, Quality; got Quality before Finishing.
  it("steps are made and shown in the picked order on every read, JYT's check last; a run made before the fix is right too", async () => {
    const t = await seedJytTemplates()
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    const maker = await login("maker")
    const runs: any = getContainer().resolve("production_runs")
    const tasksSvc: any = getContainer().resolve(TASKS_MODULE)
    const design = await (getContainer().resolve("design") as any).createDesigns({ name: "Indigo jacket", description: "x" })
    const run = await runs.createProductionRuns({
      partner_id: maker.id, status: "sent_to_partner", quantity: 1, snapshot: {}, captured_at: new Date(), design_id: design.id,
      run_type: "production", role: "maker", metadata: { source: "partner.estimate_accepted" },
    })

    // Neither the order they were seeded in nor its reverse, and JYT's check asked for first.
    const made = await api.post(`/admin/production-runs/${run.id}/add-steps`, { template_ids: [t.jyt_qc, t.st, t.pc, t.fin, t.qc] }, admin)
    expect(made.status).toBe(201)
    expect(made.data.template_ids).toEqual([t.st, t.pc, t.fin, t.qc, t.jyt_qc])

    const parentTitle = `production-run-${run.id}`
    const parentId = (await stepsOf(run.id)).children[0].parent_task_id as string
    const titles = (rows: any[]) => rows.map((x) => x.title).filter((x) => x !== parentTitle)
    const everyRead = async () => ({
      admin_run: titles((await api.get(`/admin/production-runs/${run.id}`, admin)).data.tasks),
      admin_list: titles(
        (await api.get(`/admin/production-runs?include_tasks=true&partner_id=${maker.id}`, admin)).data.production_runs[0].tasks
      ),
      partner_run: titles((await api.get(`/partners/production-runs/${run.id}`, maker.headers)).data.production_run.tasks),
      partner_list: titles((await api.get(`/partners/production-runs`, maker.headers)).data.production_runs[0].tasks),
      task_list: titles((await api.get(`/partners/assigned-tasks`, maker.headers)).data.tasks),
      task: titles((await api.get(`/partners/assigned-tasks/${parentId}`, maker.headers)).data.task.subtasks),
      subtasks: titles((await api.get(`/partners/assigned-tasks/${parentId}/subtasks`, maker.headers)).data.subtasks),
    })
    // A maker is never shown the id the run gives its own parent task.
    const theirs = [
      ...(await api.get(`/partners/production-runs/${run.id}`, maker.headers)).data.production_run.tasks,
      ...(await api.get(`/partners/production-runs`, maker.headers)).data.production_runs[0].tasks,
      ...(await api.get(`/partners/assigned-tasks`, maker.headers)).data.tasks,
      (await api.get(`/partners/assigned-tasks/${parentId}`, maker.headers)).data.task,
    ]
    expect(theirs.length).toBeGreaterThan(5)
    expect(theirs.filter((x: any) => /prod_run_/.test(x.title))).toEqual([])
    const listed = (await api.get(`/partners/assigned-tasks`, maker.headers)).data.tasks
    expect(listed.map((x: any) => x.id)).not.toContain(parentId)
    expect(listed[0].production_run).toMatchObject({ id: run.id, design_name: "Indigo jacket", quantity: 1 })
    expect((await api.get(`/partners/assigned-tasks/${parentId}`, maker.headers)).data.task.title).toBe("Indigo jacket · 1 piece")
    expect(listed[0].production_run).not.toHaveProperty("partner_id")
    const all = (want: string[]) => ({
      admin_run: want, admin_list: want, partner_run: want, partner_list: want, task_list: want, task: want, subtasks: want,
    })
    expect(await everyRead()).toEqual(all(["Stitching", "Pattern Cutting", "Finishing", "Quality Check", "JYT Quality Check"]))

    const children = (await stepsOf(run.id)).children
    const placed = [...children].sort((a, b) => a.metadata.order - b.metadata.order)
    expect(placed.map((c) => [c.metadata.order, c.title])).toEqual([
      [1, "Stitching"], [2, "Pattern Cutting"], [3, "Finishing"], [4, "Quality Check"], [5, "JYT Quality Check"],
    ])

    // An older run: nothing on its tasks says the order, and only the run's own record knows it.
    for (const c of children) {
      const { order: _order, ...rest } = c.metadata
      await tasksSvc.updateTasks({ id: c.id, metadata: { ...rest, order: null } })
    }
    await runs.updateProductionRuns({ id: run.id, dispatched_template_ids: [t.qc, t.jyt_qc, t.fin, t.pc, t.st] })
    expect(await everyRead()).toEqual(all(["Quality Check", "Finishing", "Pattern Cutting", "Stitching", "JYT Quality Check"]))
  })

  it("a JYT step (done_by jyt) is added on request but the maker cannot accept, finish or complete it (403)", async () => {
    const t = await seedJytTemplates()
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    const maker = await login("maker")
    const designId = (
      await api.post("/partners/designs", { name: "Oshen top", description: "x", design_type: "Original", priority: "High" }, maker.headers)
    ).data.design.id as string
    const runs: any = getContainer().resolve("production_runs")
    const run = await runs.createProductionRuns({
      design_id: designId,
      partner_id: maker.id,
      status: "sent_to_partner",
      quantity: 6,
      snapshot: {},
      captured_at: new Date(),
      run_type: "production",
      role: "maker",
      metadata: { source: "partner.estimate_accepted" },
    })
    // Sharlho's run, as approved: Pattern Cutting, Stitching, Finishing, Quality Check, JYT Quality Check.
    const picked = [t.pc, t.st, t.fin, t.qc, t.jyt_qc]
    const added = await api.post(`/admin/production-runs/${run.id}/add-steps`, { template_ids: picked }, admin)
    expect(added.status).toBe(201)
    expect(added.data.template_ids).toEqual(picked)
    const steps = await stepsOf(run.id)
    expect(steps.children).toHaveLength(5)

    const svc: any = getContainer().resolve(TASKS_MODULE)
    const children: any[] = await svc.listTasks({ id: steps.children.map((c: any) => c.id) })
    const jytTask = children.find((c) => c.title === "JYT Quality Check")
    const makerTask = children.find((c) => c.title === "Stitching")
    expect(jytTask.done_by).toBe("jyt")
    expect(makerTask.done_by).toBe("partner")
    const parentId = jytTask.parent_task_id

    for (const url of [
      `/partners/assigned-tasks/${jytTask.id}/accept`,
      `/partners/assigned-tasks/${jytTask.id}/finish`,
      `/partners/tasks/${jytTask.id}/accept`,
      `/partners/tasks/${jytTask.id}/finish`,
      `/partners/assigned-tasks/${parentId}/subtasks/${jytTask.id}/complete`,
    ]) {
      const r = await fail(api.post(url, {}, maker.headers))
      expect({ url, status: r.status }).toEqual({ url, status: 403 })
    }
    // The maker's own step still works.
    expect((await fail(api.post(`/partners/assigned-tasks/${makerTask.id}/accept`, {}, maker.headers))).status).toBe(200)

    // Finishing the parent completes the maker's open steps, never JYT's.
    const fin = await fail(api.post(`/partners/assigned-tasks/${parentId}/finish`, {}, maker.headers))
    expect(fin.status).toBe(200)
    const after: any[] = await svc.listTasks({ id: children.map((c) => c.id) })
    expect(after.find((c) => c.id === jytTask.id).status).not.toBe("completed")
    expect(after.filter((c) => c.id !== jytTask.id).every((c) => c.status === "completed")).toBe(true)

    expect((await stepsOf(run.id)).template_ids).toEqual(picked)
    const other = await runs.createProductionRuns({ design_id: designId, partner_id: maker.id, status: "sent_to_partner", quantity: 1, snapshot: {}, captured_at: new Date(), run_type: "production", role: "maker", metadata: {} })
    // Admin chooses freely: a pick without it stays without it.
    const free = await api.post(`/admin/production-runs/${other.id}/add-steps`, { template_ids: [t.qc] }, admin)
    expect(free.data.template_ids).toEqual([t.qc])
  })

  describe("dedicated store over the link", () => {
    const keys = (() => {
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
      return {
        privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
        publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
      }
    })()
    const AUD = "steps-instance.test"
    const link = async (path: string, body?: unknown) => {
      try {
        return { status: 200, data: await linkRequest(path, { body }) }
      } catch (e: any) {
        return { status: e.status as number, data: e.body }
      }
    }

    beforeAll(() => {
      delete process.env.JYT_INSTANCE_PROFILE
      process.env.JYT_LINK_URL = String((api as any).defaults?.baseURL || "").replace(/\/+$/, "")
      __resetLinkJtis()
    })
    afterAll(() => {
      for (const k of ENV_KEYS) {
        if (SAVED[k] === undefined) delete process.env[k]
        else process.env[k] = SAVED[k]
      }
    })

    it("creates its own template once per reference (repeat replays, reused reference with another body = 409); edits/deletes only its own", async () => {
      const t = await seedJytTemplates()
      const store = await login("dedicated")
      const other = await login("other")
      const theirs = (await api.post("/partners/task-templates", { name: "Their step" }, other.headers)).data.task_template
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        { partner_id: store.id, audience: AUD, api_url: `https://${AUD}`, instance_public_key: keys.publicKey },
      ])
      process.env.JYT_LINK_PRIVATE_KEY = keys.privateKey
      process.env.JYT_INSTANCE_AUDIENCE = AUD
      process.env.JYT_LINK_PARTNER_ID = store.id

      const c1 = await link("/link/production/task-templates", { reference_id: "tt-1", name: "Steam press" })
      expect(c1.status).toBe(200)
      expect(c1.data.replayed).toBe(false)
      const c2 = await link("/link/production/task-templates", { reference_id: "tt-1", name: "Steam press" })
      expect(c2.data.replayed).toBe(true)
      expect(c2.data.task_template.id).toBe(c1.data.task_template.id)
      const reused = await link("/link/production/task-templates", { reference_id: "tt-1", name: "Something else" })
      expect(reused.status).toBe(409)
      const own = await (getContainer().resolve(TASKS_MODULE) as any).listTaskTemplates({ owner_partner_id: store.id })
      expect(own).toHaveLength(1)

      const list = await link("/link/production/task-templates")
      const ids = (list.data.task_templates as any[]).map((x) => x.id)
      expect(ids).toEqual(expect.arrayContaining([t.qc, c1.data.task_template.id]))
      expect(ids).not.toContain(theirs.id)

      expect((await link(`/link/production/task-templates/${t.qc}`, { name: "Hacked" })).status).toBe(400)
      expect((await link(`/link/production/task-templates/${theirs.id}`, { name: "Hacked" })).status).toBe(404)
      expect((await link(`/link/production/task-templates/${theirs.id}/delete`, {})).status).toBe(404)
      const edited = await link(`/link/production/task-templates/${c1.data.task_template.id}`, { name: "Steam press v2" })
      expect(edited.data.task_template.name).toBe("Steam press v2")
      expect((await link(`/link/production/task-templates/${c1.data.task_template.id}/delete`, {})).data.deleted).toBe(true)
    })
  })
})
