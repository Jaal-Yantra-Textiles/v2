/**
 * A sample that failed the producer's check, and how long the full order's
 * price holds (founder, 2026-12-31). Real routes; services only read rows back
 * and move dates.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-sample-fault
 */
import { Modules } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { replyToSampleFault, runSampleFaultTimeouts } from "../../src/workflows/design-inquiries/sample-fault"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

// No payment provider is ever called from here.
jest.mock("../../src/api/admin/lib/create-payu-link", () => ({
  ...jest.requireActual("../../src/api/admin/lib/create-payu-link"),
  createPayuLink: jest.fn(async (i: any) => ({ payment_link: "https://pay.example/x", invoice_number: i?.invoiceNumber ?? "x" })),
}))

jest.setTimeout(300 * 1000)
const DAY = 24 * 60 * 60 * 1000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api as any, getContainer)
  type Who = Awaited<ReturnType<typeof world.login>>
  const caught = (p: Promise<any>) => p.catch((e) => e.response)
  const bills = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any
  const inquiries = () => getContainer().resolve(DESIGN_INQUIRY_MODULE) as any
  const jobRow = (id: string) => bills().retrievePurchaseBillJob(id, { relations: ["checks", "bill", "bill.adjustments", "bill.jobs"] })
  const until = async <T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> => {
    for (let i = 0; i < 100; i++) {
      const v = await read()
      if (ok(v)) return v
      await new Promise((r) => setTimeout(r, 100))
    }
    throw new Error("never happened")
  }
  const notices = async (where: any) =>
    (await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications(where, { take: 50 })) as any[]
  const mails = (who: Who, trigger: string) => notices({ channel: "email", to: who.email, trigger_type: trigger })
  /** What rang on their phone about this sample's check. */
  const phone = async (who: Who, trigger?: string) =>
    (await notices({ channel: "push", receiver_id: who.id, ...(trigger ? { trigger_type: trigger } : {}) })).filter((n) =>
      ["sample_fault_asked", "sample_fault_agreed", "sample_fault_decided", "estimate_job_rework"].includes(n.trigger_type)
    )
  const alerts = async (title: string, jobId: string) =>
    (await notices({ channel: "feed", template: "admin-ui" })).filter((n) => n.data?.title === title && String(n.data?.description).includes(jobId))

  /** A sample paid, made, and with the producer for checking. `sample: false` = an ordinary order. */
  const setup = async ({ sample = true } = {}) => {
    await createAdminUser(getContainer())
    await ensureHouseStoreRegion(getContainer())
    const admin = await getAuthHeaders(api as any)
    const producer = await world.login("Fault Studio")
    const maker = await world.login("Fault Tailor")
    await world.rate(maker.id, "hand_embroidery")
    await world.makeProducer(producer.id)
    await world.warehouse(producer.id, "Studio store")
    await world.warehouse(maker.id, "Workshop")
    const designId = (
      await api.post("/partners/designs", { name: "Fault shirt", description: "A shirt", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    const request = (
      await api.post(
        `/partners/designs/${designId}/estimate-requests`,
        { maker_ids: [maker.id], facets: { technique: "stitching", quantity: 1 }, ...(sample ? { purpose: "sample", full_quantity: 80 } : {}) },
        producer.headers
      )
    ).data.estimate_request
    await api.post(
      `/partners/inquiries/${request.id}/submit`,
      { verdict: "can_make", unit_price: 1200, ...(sample ? { full_order: { unit_price: 450 } } : {}) },
      maker.headers
    )
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${request.id}/accept`,
      { response_id: request.estimates[0].response_id, payment_mode: "deposit" },
      producer.headers
    )
    await world.payBill(took.data.bill.id)
    const [job] = await bills().listPurchaseBillJobs({ bill_id: took.data.bill.id })
    await world.finishJob(maker, job.production_run_id, 1)
    if (sample) await api.post(`/partners/production-runs/${job.production_run_id}/count-in`, {}, producer.headers)
    const checkable = () =>
      until(() => jobRow(job.id), (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming" && !j.rework_task_id)
    await checkable()
    const check = (body: any) => caught(api.post(`/partners/estimate-jobs/${job.id}/quality-check`, body, producer.headers))
    const reply = (body: any, who: Who = maker) => caught(api.post(`/partners/estimate-jobs/${job.id}/fault-reply`, body, who.headers))
    const decide = (body: any, headers: any = admin) => caught(api.post(`/admin/estimate-jobs/${job.id}/fault-decision`, body, headers))
    const staffView = async () => (await api.get(`/admin/estimate-jobs/${job.id}`, admin)).data
    const view = async (who: Who) => (await api.get(`/partners/production-runs/${job.production_run_id}/quality-failures`, who.headers)).data
    const redo = async () => {
      const row = await jobRow(job.id)
      await api.post(`/partners/assigned-tasks/${row.rework_task_id}/finish`, {}, maker.headers)
      await checkable()
    }
    return { admin, producer, maker, designId, requestId: request.id as string, jobId: job.id as string, billId: took.data.bill.id as string, check, reply, decide, staffView, view, redo }
  }
  const jobOf = (v: any) => v.estimate_job ?? v.job

  it("the maker says it is their mistake: they make another at their own cost, and are paid once", async () => {
    const t = await setup()
    const before = await bills().retrievePurchaseBill(t.billId, { relations: ["payments", "adjustments", "jobs"] })
    const failed = await t.check({ result: "failed", notes: "The collar is crooked" })
    expect(failed.status).toBe(201)
    expect(failed.data.check.outcome).toBe("asked_maker")

    // Nothing is due and nothing can be paid out while it is open.
    expect(jobOf(await t.staffView())).toMatchObject({
      state: "fault_asked",
      fault: { waiting_for: "maker" },
      payout_hold: { reason: "awaiting_quality_check" },
      bill: { balance_on_hold: true },
      rework_task_id: null,
    })
    expect((await mails(t.maker, "sample_fault_asked"))).toHaveLength(1)
    const told = await phone(t.maker, "sample_fault_asked")
    expect(told).toHaveLength(1)
    expect(told[0].data).toMatchObject({
      title: "Please answer about your sample of Fault shirt",
      description: "The producer says your sample is not right. Please answer within 2 days.",
    })
    // No app screen takes the answer: a run id here would open one that cannot.
    expect(told[0].data.production_run_id).toBeUndefined()
    expect(told[0].data.url).toMatch(/^\/production-runs\//)
    const waiting = async (who: Who) => (await api.get("/partners/asks", who.headers)).data.asks.filter((a: any) => a.kind === "sample_fault")
    expect(await waiting(t.maker)).toEqual([expect.objectContaining({ resource_id: t.jobId, line: "The collar is crooked", due_at: expect.any(String), app: { screen: "web", id: null } })])
    expect(await waiting(t.producer)).toHaveLength(0)
    const makers = await t.view(t.maker)
    expect(makers.job).toMatchObject({ state: "fault_asked", checks: [{ outcome: "asked_maker", notes: "The collar is crooked" }] })
    expect(makers.job.fault_answer_by).toBeTruthy()
    expect(makers.job.is_sample).toBe(true)
    // Pressing it again is refused.
    expect((await t.check({ result: "failed", notes: "again" })).data.message).toMatch(/already reported/)

    // Two answers at once: one counts.
    const both = await Promise.all([t.reply({ my_mistake: true }), t.reply({ my_mistake: false, note: "It was like the drawing" })])
    expect(both.filter((r) => r.status === 201)).toHaveLength(1)
    const row = await jobRow(t.jobId)
    expect(await waiting(t.maker)).toHaveLength(0)
    // They said it themself: their phone does not tell them.
    if (both[0].status === 201) expect(await phone(t.maker)).toHaveLength(1)
    else {
      expect(row.fault_with_jyt_at).toBeTruthy()
      expect((await t.decide({ maker_at_fault: true, reason: "The drawing shows it straight" })).status).toBe(201)
    }
    await t.redo()

    // The same job, the same bill: no line, payment or credit was added.
    const after = await bills().retrievePurchaseBill(t.billId, { relations: ["payments", "adjustments", "jobs"] })
    expect([after.jobs.length, after.adjustments.length, Number(after.total)]).toEqual([before.jobs.length, before.adjustments.length, Number(before.total)])
    expect((await t.check({ result: "passed" })).status).toBe(201)
    const done = jobOf(await t.staffView())
    expect(done).toMatchObject({ state: "checked", reworks_used: 1, fault: null })
    // Once for the work (1200), their 10% and the pattern (1000), not again for the second try.
    expect(done.maker_owed).toBe(2320)
  })

  it("only the maker answers, a no needs a reason, and nobody answers a question that is not there", async () => {
    const t = await setup()
    expect((await t.reply({ my_mistake: true })).data.message).toMatch(/no open question/)
    expect((await t.decide({ maker_at_fault: true, reason: "Nothing asked" })).data.message).toMatch(/no open question/)
    await t.check({ result: "failed", notes: "Too long" })
    const stranger = await world.login("Fault Stranger")
    expect((await t.reply({ my_mistake: true }, stranger)).status).toBe(404)
    expect((await t.reply({ my_mistake: true }, t.producer)).status).toBe(404)
    expect((await t.reply({ my_mistake: false })).data.message).toMatch(/why/)
    expect((await t.reply({ my_mistake: "yes" })).status).toBe(400)
    expect((await t.decide({ maker_at_fault: true, reason: "x".repeat(5) }, t.maker.headers)).status).toBe(401)
    // JYT waits for the maker's two days, and does not go round the question.
    expect((await t.decide({ maker_at_fault: true, reason: "Too early" })).data.message).toMatch(/can still answer/)
    const round = await caught(api.post(`/admin/estimate-jobs/${t.jobId}/quality-check`, { result: "failed", notes: "x" }, t.admin))
    expect(round.data.message).toMatch(/fault decision/)
    expect((await jobRow(t.jobId)).fault_check_id).toBeTruthy()
  })

  it("the maker disagrees and JYT finds it is not their mistake: paid once as agreed, and the sample can be decided on", async () => {
    const t = await setup()
    await t.check({ result: "failed", notes: "Wrong blue" })
    const no = await t.reply({ my_mistake: false, note: "This is the blue you sent" })
    expect(no.data.reply).toMatchObject({ answer: "disagreed", outcome: "with_jyt" })
    expect((await t.reply({ my_mistake: true })).data.message).toMatch(/JYT is deciding/)
    expect(await alerts("Decide about a failed sample", t.jobId)).toHaveLength(1)
    expect(jobOf(await t.staffView())).toMatchObject({ state: "fault_with_jyt", fault: { waiting_for: "jyt" }, payout_hold: { reason: "awaiting_quality_check" } })
    const listed = (await api.get("/admin/estimate-jobs?state=fault_with_jyt", t.admin)).data.estimate_jobs
    expect(listed.map((j: any) => j.id)).toContain(t.jobId)

    expect((await t.decide({ maker_at_fault: false })).status).toBe(400)
    // Two staff members at once, with opposite answers.
    const both = await Promise.all([
      t.decide({ maker_at_fault: false, reason: "The cloth we sent is that blue" }),
      t.decide({ maker_at_fault: true, reason: "The maker chose the cloth" }),
    ])
    expect(both.map((r) => r.status).sort()).toEqual([201, 400])
    const maker = both[1].status === 201
    const job = jobOf(await t.staffView())
    expect(job.state).toBe(maker ? "rework" : "checked")
    expect(job.checks.filter((c: any) => c.fault_decision)).toHaveLength(1)
    for (const who of [t.producer, t.maker]) {
      expect(await mails(who, "sample_fault_decided")).toHaveLength(1)
      const [push, ...more] = await phone(who, "sample_fault_decided")
      expect(more).toHaveLength(0)
      expect(push.data.title).toBe("JYT decided about the sample of Fault shirt")
      expect(push.data.url).toMatch(who === t.maker ? /^\/production-runs\// : /^\/designs\//)
    }
    // Asked, then decided: never a third message about the rework.
    expect(await phone(t.maker)).toHaveLength(2)
    if (maker) return
    expect(job.bill.balance_on_hold).toBe(false)
    // Decided is decided: no report about the same pieces afterwards.
    expect((await t.view(t.producer)).report?.open ?? false).toBe(false)
    const list = (await api.get(`/partners/designs/${t.designId}/estimate-requests`, t.producer.headers)).data.estimate_requests
    expect(list.find((r: any) => r.id === t.requestId).sample.can_decide).toBe(true)
  })

  it("two days without an answer: JYT decides, once, and a late answer does not count", async () => {
    const t = await setup()
    await t.check({ result: "failed", notes: "Loose buttons" })
    const told = new Date((await jobRow(t.jobId)).fault_told_at).getTime()
    expect((await runSampleFaultTimeouts(getContainer(), new Date(told + 2 * DAY - 60_000))).with_jyt).not.toContain(t.jobId)

    const late = new Date(told + 2 * DAY + 60_000)
    // The job twice and the maker's answer, all together: one of them wins.
    const [a, b, answer] = await Promise.all([
      runSampleFaultTimeouts(getContainer(), late),
      runSampleFaultTimeouts(getContainer(), late),
      replyToSampleFault(getContainer(), { job_id: t.jobId, maker_partner_id: t.maker.id, my_mistake: true }).catch((e) => e),
    ])
    const flagged = [...a.with_jyt, ...b.with_jyt].filter((id) => id === t.jobId).length
    expect(flagged + (answer instanceof Error ? 0 : 1)).toBe(1)
    if (flagged) {
      expect(await alerts("Decide about a failed sample", t.jobId)).toHaveLength(1)
      expect((await runSampleFaultTimeouts(getContainer(), late)).with_jyt).not.toContain(t.jobId)
      expect((await t.reply({ my_mistake: true })).data.message).toMatch(/JYT is deciding/)
      expect((await t.decide({ maker_at_fault: true, reason: "Buttons must hold" })).data.decision).toMatchObject({ outcome: "rework" })
    }
    expect(jobOf(await t.staffView())).toMatchObject({ state: "rework", reworks_used: 1 })
  })

  it("a maker we could not email: staff see it, the two days do not start, and it is tried again", async () => {
    const t = await setup()
    const partners: any = getContainer().resolve(PARTNER_MODULE)
    const [person] = await partners.listPartnerAdmins({ email: t.maker.email })
    await partners.updatePartnerAdmins({ id: person.id, is_active: false })
    await t.check({ result: "failed", notes: "One sleeve is missing" })
    expect(jobOf(await t.staffView())).toMatchObject({ state: "fault_asked", fault: { waiting_for: "not_told", answer_by: null } })
    expect(await alerts("Maker not told about a failed sample", t.jobId)).toHaveLength(1)
    // However long it takes, silence is not an answer.
    const out = await runSampleFaultTimeouts(getContainer(), new Date(Date.now() + 30 * DAY))
    expect([...out.with_jyt, ...out.told]).not.toContain(t.jobId)

    await partners.updatePartnerAdmins({ id: person.id, is_active: true })
    expect((await runSampleFaultTimeouts(getContainer())).told).toContain(t.jobId)
    expect(jobOf(await t.staffView()).fault.waiting_for).toBe("maker")
    expect(await mails(t.maker, "sample_fault_asked")).toHaveLength(1)
    expect((await runSampleFaultTimeouts(getContainer())).told).not.toContain(t.jobId)
  })

  it("the producer may take the sample after all; the third failure returns the money; an ordinary order is not asked about", async () => {
    const t = await setup()
    await t.check({ result: "failed", notes: "Crooked" })
    expect((await t.check({ result: "passed" })).status).toBe(201)
    expect(jobOf(await t.staffView())).toMatchObject({ state: "checked", fault: null })
    expect((await t.reply({ my_mistake: true })).data.message).toMatch(/no open question/)

    const u = await setup()
    for (const round of [1, 2, 3]) {
      expect((await u.check({ result: "failed", notes: `round ${round}` })).data.check.outcome).toBe("asked_maker")
      const r = await u.reply({ my_mistake: true })
      expect(r.data.reply.outcome).toBe(round < 3 ? "rework" : "money_back")
      if (round < 3) await u.redo()
    }
    const row = await jobRow(u.jobId)
    expect(row).toMatchObject({ status: "cancelled", fault_check_id: null })
    expect(row.bill.adjustments.map((a: any) => [a.kind, Number(a.amount)])).toEqual([["credit", 1446]])
    // The bill was 2446: the pattern was made, so its 1000 stays with the maker.
    expect(Number(row.bill.total)).toBe(2446)

    const v = await setup({ sample: false })
    expect((await v.check({ result: "failed", notes: "Hem" })).data.check.outcome).toBe("rework")
  })

  it("the full order's price holds 90 days from the day it was given, then 14 from the approval, never past the 90", async () => {
    const days = (d: any, from: number) => (new Date(d).getTime() - from) / DAY
    const t = await setup()
    const [resp] = await inquiries().listDesignInquiryResponses({ inquiry_id: t.requestId })
    const [price] = await inquiries().listDesignInquiryPrices({ response_id: resp.id })
    expect(days(price.firm_until, new Date(resp.submitted_at).getTime())).toBeCloseTo(90, 1)
    // The sample's own price keeps its 14 days.
    expect(days(resp.firm_until, new Date(resp.submitted_at).getTime())).toBeCloseTo(14, 1)
    // Both sides read the date.
    const seen = (await api.get(`/partners/inquiries/${t.requestId}`, t.maker.headers)).data
    expect(new Date(seen.response.full_order.firm_until).getTime()).toBe(new Date(price.firm_until).getTime())

    // Approved on day 89: one day left, not 14.
    await inquiries().updateDesignInquiryPrices({ id: price.id, firm_until: new Date(Date.now() + DAY) })
    await t.check({ result: "passed" })
    const approve = (x: any) => api.post(`/partners/designs/${x.designId}/estimate-requests/${x.requestId}/sample-decision`, { decision: "approve" }, x.producer.headers)
    const late = (await approve(t)).data.full_requests[0].estimates[0]
    expect(late.state).toBe("firm")
    expect(days(late.firm_until, Date.now())).toBeCloseTo(1, 1)

    const u = await setup()
    await u.check({ result: "passed" })
    const early = (await approve(u)).data.full_requests[0].estimates[0]
    expect(days(early.firm_until, Date.now())).toBeCloseTo(14, 1)
  })
})
