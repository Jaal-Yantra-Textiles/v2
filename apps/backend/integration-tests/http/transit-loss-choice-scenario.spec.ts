/**
 * Founder, 2026-12-28: "For now credit it them for next production or
 * replacement both." A producer is made whole for pieces lost between makers,
 * at JYT's cost, and chooses how.
 *
 * Stitcher A makes 6 tops at ₹800 (₹4,800) for the producer; one piece is
 * lost on the way to the embroiderer. Over HTTP this proves:
 *  - the loss records the PRODUCER (not the maker), the producer is told, and
 *    sees it with both choices on the portal list (also through their own run);
 *  - CREDIT: ₹800 comes off their next production bill (₹1,600 → link for
 *    ₹800), booked as a `transit_loss_credit` linked to the loss, and is spent;
 *  - REPLACEMENT: a waived bill + job for 1 piece at ₹800 goes to maker A; the
 *    producer pays nothing, A's run carries ₹680 (₹800 less JYT's 15%), and the
 *    original estimate still points at the original run;
 *  - staff see unchosen losses, act for the producer, and are alerted once
 *    after 14 days without a choice.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/transit-loss-choice-scenario
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import alertJob from "../../src/jobs/transit-loss-choice-alerts"
import { DESIGN_INQUIRY_MODULE } from "../../src/modules/design_inquiry"
import { TASKS_MODULE } from "../../src/modules/tasks"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { makeTransitLossFixture } from "../helpers/transit-loss-job"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(300 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let admin: any
  const fx = makeTransitLossFixture(api, getContainer, () => admin)

  beforeAll(async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    admin = await getAuthHeaders(api)
  })

  const adminAlerts = async (title: RegExp) => {
    const notifications: any = getContainer().resolve(Modules.NOTIFICATION)
    const rows: any[] = await notifications.listNotifications({ template: "admin-ui" }, { take: 500, order: { created_at: "DESC" } })
    return rows.filter((n) => title.test(String(n?.data?.title ?? "")))
  }

  it("credit: the producer takes ₹800 off the next production bill", async () => {
    const job = await fx.stageJob("credit")
    const loss = await job.loseOne()
    expect(loss.producer_partner_id).toBe(job.producer.id)
    expect(loss.partner_id).toBe(job.makerA.id)
    expect(loss.producer_choice).toBeNull()

    // The producer sees it, with both choices, on the list and through their own run.
    const mine = await api.get("/partners/transit-losses", job.producer.headers)
    const row = mine.data.transit_losses.find((t: any) => t.id === loss.id)
    expect(row).toMatchObject({ pieces_lost: 1, amount: 800, choices: ["credit", "replacement"], producer_choice: null })
    const parentRunId = (await job.runs.retrieveProductionRun(job.runAId)).parent_run_id
    const viaRun = await api.get(`/partners/transit-losses?production_run_id=${parentRunId}`, job.producer.headers)
    expect(viaRun.data.transit_losses.map((t: any) => t.id)).toContain(loss.id)

    const chose = await api.post(`/partners/transit-losses/${loss.id}/choose`, { choice: "credit" }, job.producer.headers)
    expect(chose.data.transit_loss).toMatchObject({
      producer_choice: "credit",
      credit_amount: 800,
      credit_used: 0,
      credit_remaining: 800,
      choices: [],
    })

    // Next production: 2 pieces at ₹800 = ₹1,600; the credit leaves ₹800 to pay.
    const designId = await fx.newDesign(job.producer, "credit-next")
    const { req } = await fx.askAndQuote(job.producer, job.makerA, designId, { quantity: 2, unit_price: 800 })
    const accepted = await fx.accept(job.producer, designId, req)
    expect(accepted.status).toBe(201)
    const billId = accepted.data.bill.id
    const bill = await job.bills.retrievePurchaseBill(billId, { relations: ["adjustments", "payments"] })
    const credits = bill.adjustments.filter((a: any) => a.reason === "transit_loss_credit")
    expect(credits).toHaveLength(1)
    expect(credits[0]).toMatchObject({ kind: "credit", status: "active", transit_loss_id: loss.id })
    expect(Number(credits[0].amount)).toBe(800)
    const pending = await fx.pendingPayments(billId)
    expect(pending).toHaveLength(1)
    expect(Number(pending[0].amount)).toBe(800)

    const after = await api.get("/partners/transit-losses", job.producer.headers)
    expect(after.data.transit_losses.find((t: any) => t.id === loss.id)).toMatchObject({ credit_used: 800, credit_remaining: 0 })

    // Paying the ₹800 sends the job as usual; the credit is not spent again on a later bill.
    await fx.payBill(billId)
    const design2 = await fx.newDesign(job.producer, "credit-later")
    const { req: req2 } = await fx.askAndQuote(job.producer, job.makerA, design2, { quantity: 1, unit_price: 900 })
    const later = await fx.accept(job.producer, design2, req2)
    const laterBill = await job.bills.retrievePurchaseBill(later.data.bill.id, { relations: ["adjustments"] })
    expect(laterBill.adjustments.filter((a: any) => a.reason === "transit_loss_credit")).toHaveLength(0)
  })

  it("replacement: a waived job for the lost piece goes to the maker; the producer pays nothing", async () => {
    const job = await fx.stageJob("replace")
    const loss = await job.loseOne()
    // Founder 2026-12-29: the replacement copies the original job's picked steps; JYT's check is still last.
    const tasks: any = getContainer().resolve(TASKS_MODULE)
    const [prod] = await tasks.createTaskCategories([{ name: "Production" }])
    const mk = (name: string, extra: Record<string, unknown> = {}) =>
      tasks.createTaskTemplates({ name, description: name, category_id: prod.id, ...extra })
    const finishing = (await mk("Finishing")).id as string
    const qc = (await mk("Quality Check")).id as string
    const jytQc = (await mk("JYT Quality Check", { done_by: "jyt" })).id as string
    await job.bills.updatePurchaseBillJobs({ id: job.jobA.id, task_template_ids: [finishing, qc] })
    const res = await api.post(`/partners/transit-losses/${loss.id}/choose`, { choice: "replacement" }, job.producer.headers)
    expect(res.status).toBe(200)
    expect(res.data.transit_loss).toMatchObject({ producer_choice: "replacement" })
    const { bill_id, job_id } = res.data.replacement
    expect(res.data.transit_loss).toMatchObject({ replacement_bill_id: bill_id, replacement_job_id: job_id })

    const bill = await job.bills.retrievePurchaseBill(bill_id, { relations: ["payments", "jobs"] })
    expect(bill.buyer_partner_id).toBe(job.producer.id)
    expect(Number(bill.total)).toBe(800)
    // Waived in full: no money asked, nothing pending.
    expect(bill.payments.map((p: any) => p.status)).toEqual(["waived"])
    expect(Number(bill.payments[0].amount)).toBe(800)
    expect(await fx.pendingPayments(bill_id)).toHaveLength(0)

    const [rjob] = await job.bills.listPurchaseBillJobs({ id: job_id })
    expect(rjob).toMatchObject({ maker_partner_id: job.makerA.id, quantity: 1, status: "sent", replaces_transit_loss_id: loss.id })
    expect(Number(rjob.amount)).toBe(800)
    const makerRun = await job.runs.retrieveProductionRun(rjob.production_run_id)
    expect(makerRun).toMatchObject({ partner_id: job.makerA.id, quantity: 1, status: "sent_to_partner" })
    expect(Number(makerRun.partner_cost_estimate)).toBe(680)
    expect(rjob.task_template_ids).toEqual([finishing, qc])
    expect(makerRun.dispatched_template_ids).toEqual([finishing, qc, jytQc])
    // Not chained behind the earlier stage, and the original estimate keeps its run.
    expect(makerRun.depends_on_run_ids ?? []).toEqual([])
    const response = await (getContainer().resolve(DESIGN_INQUIRY_MODULE) as any).retrieveDesignInquiryResponse(
      job.jobA.design_inquiry_response_id
    )
    expect(response.production_run_id).toBe(job.runAId)
  })

  it("staff list unchosen losses, act for the producer, and are alerted once after 14 days", async () => {
    const job = await fx.stageJob("staff")
    const loss = await job.loseOne()
    const unchosen = await api.get(`/admin/transit-losses?unchosen=true&producer_partner_id=${job.producer.id}`, admin)
    expect(unchosen.data.transit_losses.map((t: any) => t.id)).toEqual([loss.id])

    // 15 days old, no choice: one alert, stamped, never repeated.
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg("transit_loss").where({ id: loss.id }).update({ created_at: new Date(Date.now() - 15 * 86_400_000) })
    const before = (await adminAlerts(/has not chosen/)).length
    await alertJob(getContainer())
    await alertJob(getContainer())
    expect((await adminAlerts(/has not chosen/)).length).toBe(before + 1)
    const [stamped] = await job.transfers.listTransitLosses({ id: loss.id })
    expect(stamped.choice_reminded_at).toBeTruthy()
    expect(stamped.producer_choice).toBeNull()

    const chose = await api.post(`/admin/transit-losses/${loss.id}/choose`, { choice: "credit" }, admin)
    expect(chose.data.transit_loss).toMatchObject({ producer_choice: "credit", credit_remaining: 800 })
    const listed = await api.get(`/admin/transit-losses?producer_choice=credit&producer_partner_id=${job.producer.id}`, admin)
    expect(listed.data.count).toBe(1)
  })
})
