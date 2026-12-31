/**
 * Founder 2026-12-28 — a producer (or JYT staff) swaps a stalled maker:
 *
 *  - only after 10 days with no progress; only the run's producer (maker and
 *    outsiders: 404);
 *  - the stalled maker keeps the pieces they made and is paid for exactly
 *    those; the new maker gets the rest at the SAME agreed rate and must
 *    accept; amounts add up to the agreed total, the bill does not change;
 *  - the job, the accepted estimate and the producer's run follow the new run;
 *  - no second swap until the new run has been quiet 10 days;
 *  - both makers and the producer are told;
 *  - the stalled maker's own completion opens no quality check (it belongs to
 *    the new run);
 *  - staff swap on the same rule; none made → the old run is cancelled and
 *    no money moves.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-maker-swap-scenario
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { materialHoldForJob } from "../../src/lib/jyt-materials"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)
// The media library accepts only addresses in our storage; the test storage is this prefix.
process.env.PARTNER_MEDIA_URL_BASES = "https://cdn.test/partners/"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `recv-${unique}@jyt.test`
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
  const warehouse = async (partnerId: string, name: string) => {
    const loc = await (getContainer().resolve(Modules.STOCK_LOCATION) as any).createStockLocations({ name: `${name} ${partnerId.slice(-6)}` })
    const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
    await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: loc.id } }])
    return loc.id as string
  }
  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  it("the producer swaps a stalled maker; staff swap again with nothing made", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const producer = await login("producer")
    const plans: any = container.resolve(PARTNER_PLAN_MODULE)
    const plan = await plans.createPartnerPlans({
      name: `Producer ${producer.id}`,
      slug: `producer-${producer.id.toLowerCase()}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: producer.id, plan_id: plan.id, status: "active", current_period_start: new Date() })
    const maker = await login("maker")
    const outsider = await login("outsider")
    const maker2 = await login("maker2")
    const maker3 = await login("maker3")
    const adminHeaders = await getAuthHeaders(api)
    await createCapabilityRateWorkflow(container).run({
      input: {
        partner_id: maker.id,
        technique: "stitching",
        unit: "piece",
        price_low: 800,
        price_high: 1000,
        setup_fee: 0,
        lead_days: 10,
        source: "partner_quoted",
        status: "confirmed",
      } as any,
    })
    const home = await warehouse(producer.id, "Producer home")
    await warehouse(maker.id, "Maker")
    const outsiderWh = await warehouse(outsider.id, "Outsider")

    const designId = (
      await api.post("/partners/designs", { name: "Matka top", description: "x", design_type: "Original", priority: "High" }, producer.headers)
    ).data.design.id as string
    const req = (
      await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [maker.id], facets: { technique: "stitching", quantity: 6 } }, producer.headers)
    ).data.estimate_request
    await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 800 }, maker.headers)
    const took = await api.post(
      `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
      { response_id: req.estimates[0].response_id, payment_mode: "full" },
      producer.headers
    )
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const [pending] = await bills.listPurchaseBillPayments({ bill_id: took.data.bill.id, status: "pending" })
    await processPayuLinkWebhook(
      container,
      { status: "success", udf1: `pbill:${pending.id}`, txnid: `T-${pending.id}` },
      { verifyTransaction: (async (_t: string, _m?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })) as any }
    )
    const [job] = await bills.listPurchaseBillJobs({ bill_id: took.data.bill.id })
    const runId = job.production_run_id as string
    const runs: any = container.resolve("production_runs")
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const n: any = container.resolve(Modules.NOTIFICATION)
    for (const step of ["accept", "start"]) {
      await api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers)
    }
    const before = await runs.retrieveProductionRun(runId)
    const agreed = Number(before.partner_cost_estimate)
    expect(agreed).toBeGreaterThan(0)
    const adjBefore = (await bills.listPurchaseBillAdjustments({ bill_id: took.data.bill.id })).length

    // What the producer's own run page shows about the job and the swap (portal "Swap maker").
    const page = async () =>
      (await api.get(`/partners/production-runs/${before.parent_run_id}`, producer.headers)).data.estimate_job
    const p0 = await page()
    expect(p0.maker_run.id).toBe(runId)
    expect(p0.swap).toMatchObject({ can_swap: false, stall_days: 10, declined: false, swapped_in: false, quantity: 6 })
    expect(p0.swap.unit_rate).toBeCloseTo(Number(job.amount) / 6, 2)

    const swap = (who: any, id: string, newMaker: string) =>
      fail(api.post(`/partners/production-runs/${id}/swap-maker`, { new_maker_id: newMaker, reason: "No progress for weeks" }, who.headers))

    // Not before 10 quiet days.
    expect((await swap(producer, runId, maker2.id)).status).toBe(400)
    await pg.raw(`update production_runs set produced_quantity = 2, updated_at = now() - interval '11 days' where id = ?`, [runId])
    expect((await page()).swap.can_swap).toBe(true)
    // Only the producer; never to the same maker.
    expect((await swap(maker, runId, maker2.id)).status).toBe(404)
    expect((await swap(outsider, runId, maker2.id)).status).toBe(404)
    expect((await swap(producer, runId, maker.id)).status).toBe(400)

    const done = await swap(producer, runId, maker2.id)
    expect(done.status).toBe(200)
    const s = done.data.swap
    expect(s).toMatchObject({ old_run_id: runId, made: 2, remaining: 4 })
    expect(s.old_maker_paid_for + s.new_maker_amount).toBeCloseTo(agreed, 2)
    expect(s.old_maker_paid_for).toBeCloseTo((agreed * 2) / 6, 2)

    // Read the rows back.
    const oldRun = await runs.retrieveProductionRun(runId)
    expect(oldRun).toMatchObject({ quantity: 2, status: "in_progress", partner_id: maker.id })
    expect(Number(oldRun.partner_cost_estimate)).toBeCloseTo(s.old_maker_paid_for, 2)
    const newRun = await runs.retrieveProductionRun(s.new_run_id)
    expect(newRun).toMatchObject({ quantity: 4, status: "sent_to_partner", partner_id: maker2.id, parent_run_id: oldRun.parent_run_id })
    expect(Number(newRun.partner_cost_estimate)).toBeCloseTo(s.new_maker_amount, 2)
    expect(newRun.metadata).toMatchObject({ swapped_from_run_id: runId, purchase_bill_job_id: job.id })
    const jobNow = await bills.retrievePurchaseBillJob(job.id)
    expect(jobNow).toMatchObject({ production_run_id: s.new_run_id, status: "sent" })
    expect(Number(jobNow.amount)).toBe(Number(job.amount))
    expect((await runs.retrieveProductionRun(oldRun.parent_run_id)).sub_partner_id).toBe(maker2.id)
    expect((await bills.listPurchaseBillAdjustments({ bill_id: took.data.bill.id })).length).toBe(adjBefore) // the bill never moved

    // The job now names the NEW maker: tasks, notices, the material hold and the reads follow it.
    expect(jobNow.maker_partner_id).toBe(maker2.id)
    const adminJobs = (await api.get(`/admin/estimate-jobs?maker_partner_id=${maker2.id}`, adminHeaders)).data.estimate_jobs
    const row = adminJobs.find((j: any) => j.id === job.id)
    expect(row).toBeTruthy()
    expect(row.maker.id).toBe(maker2.id)
    expect(row.maker_run).toMatchObject({ id: s.new_run_id, swapped_from_run_id: runId })
    // Owed to the new maker: their 4 of 6, not the whole job.
    // (the job's whole price is rounded to rupees for PayU, so within ₹1)
    expect(Math.abs(row.maker_owed - s.new_maker_amount)).toBeLessThanOrEqual(1)
    // JYT fabric sent to the new maker, not counted in there yet, holds THEIR job.
    const fabric = await bills.createPurchaseBillMaterials({
      bill_id: took.data.bill.id,
      design_id: job.design_id,
      producer_partner_id: producer.id,
      inventory_item_id: "iitem_swaptest",
      source: "jyt_location",
      location_id: home,
      maker_partner_id: maker2.id,
      quantity: 5,
      unit_cost: 100,
      fee_bps: 0,
      gst_bps: 0,
      cost_amount: 500,
      fee_amount: 0,
      gst_amount: 0,
      amount: 500,
      terms: "on_account",
      status: "active",
    })
    expect(await materialHoldForJob(container, jobNow, { assign: false })).toBe("material_not_at_maker")
    await bills.deletePurchaseBillMaterials(fabric.id)

    // Everyone told.
    const to = async (id: string) => (await n.listNotifications({ receiver_id: id, trigger_type: "estimate_maker_swapped" }, { take: 20 })) as any[]
    expect((await to(maker2.id)).some((x) => /accept at the agreed rate/i.test(x.data?.title ?? ""))).toBe(true)
    expect((await to(maker.id)).some((x) => /reduced to the pieces you made/i.test(x.data?.title ?? ""))).toBe(true)
    expect((await to(producer.id)).length).toBeGreaterThan(0)

    // The page follows the new maker's run, waiting for them to accept at the old rate.
    const p1 = await page()
    expect(p1.maker_run.id).toBe(s.new_run_id)
    expect(p1.maker.id).toBe(maker2.id)
    expect(p1.swap).toMatchObject({ can_swap: false, swapped_in: true, waiting_for_accept: true, declined: false })
    expect(p1.swap.unit_rate).toBeCloseTo(Number(job.amount) / 6, 2)

    // No second swap inside the new maker's 10 days.
    expect((await swap(producer, s.new_run_id, maker3.id)).status).toBe(400)

    // The new maker accepts at that rate; the stalled maker finishes their 2 — no check opens on their run.
    expect((await fail(api.post(`/partners/production-runs/${s.new_run_id}/accept`, {}, maker2.headers))).status).toBe(200)
    expect((await page()).swap.waiting_for_accept).toBe(false)
    await api.post(`/partners/production-runs/${runId}/finish`, {}, maker.headers)
    expect((await fail(api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 2 }, maker.headers))).status).toBe(200)
    await new Promise((r) => setTimeout(r, 1500))
    expect((await bills.retrievePurchaseBillJob(job.id)).quality_check_task_id ?? null).toBeNull()

    // Staff: the new maker never started either; after 10 quiet days staff move it on — nothing made, nothing moves.
    await pg.raw(`update production_runs set updated_at = now() - interval '11 days' where id = ?`, [s.new_run_id])
    const staff = await fail(
      api.post(`/admin/production-runs/${s.new_run_id}/swap-maker`, { new_maker_id: maker3.id, reason: "Maker 2 went quiet" }, adminHeaders)
    )
    expect(staff.status).toBe(200)
    expect(staff.data.swap).toMatchObject({ made: 0, remaining: 4, old_maker_paid_for: 0 })
    expect(staff.data.swap.new_maker_amount).toBeCloseTo(s.new_maker_amount, 2)
    const run2 = await runs.retrieveProductionRun(s.new_run_id)
    expect(run2).toMatchObject({ status: "cancelled", cancelled_reason: "Job moved to another maker" })
    expect((await to(maker2.id)).some((x) => x.data?.title === "Job moved to another maker")).toBe(true)
    expect((await bills.retrievePurchaseBillJob(job.id)).production_run_id).toBe(staff.data.swap.new_run_id)
    expect((await bills.listPurchaseBillAdjustments({ bill_id: took.data.bill.id })).length).toBe(adjBefore)

    // Maker 3 turns the swapped job down: the job is NOT released — no credit, no
    // cancelled parent, the producer is told to pick another maker and may do so at once.
    const run3Id = staff.data.swap.new_run_id as string
    // A place JYT set follows the job to the next maker, and stays JYT's to change.
    expect(await runs.retrieveProductionRun(run3Id)).toMatchObject({ send_to_location_id: home, send_to_set_by: "default" })
    expect((await fail(api.post(`/admin/production-runs/${run3Id}/send-to`, { kind: "location", location_id: home }, adminHeaders))).status).toBe(200)
    expect((await fail(api.post(`/partners/production-runs/${run3Id}/decline`, { reason: "other", notes: "My mother is ill" }, maker3.headers))).status).toBe(200)
    let told: any[] = []
    for (let i = 0; i < 20 && !told.length; i++) {
      await new Promise((r) => setTimeout(r, 500))
      told = await n.listNotifications({ receiver_id: producer.id, channel: "feed", trigger_type: "estimate_swapped_run_declined" }, { take: 5 })
    }
    expect(told.length).toBe(1)
    expect(told[0].data.description).toContain("Their reason: My mother is ill. Nothing changed")
    const jobAfterDecline = await bills.retrievePurchaseBillJob(job.id)
    expect(jobAfterDecline).toMatchObject({ status: "sent", production_run_id: run3Id })
    expect((await runs.retrieveProductionRun(oldRun.parent_run_id)).status).not.toBe("cancelled")
    expect((await bills.listPurchaseBillAdjustments({ bill_id: took.data.bill.id })).length).toBe(adjBefore)

    const p3 = await page()
    expect(p3.maker_run.id).toBe(run3Id)
    expect(p3.swap).toMatchObject({ declined: true, can_swap: true, declined_reason: "My mother is ill" })

    const again = await swap(producer, run3Id, maker2.id)
    expect(again.status).toBe(200)
    expect(again.data.swap).toMatchObject({ made: 0, remaining: 4 })
    expect(await runs.retrieveProductionRun(again.data.swap.new_run_id)).toMatchObject({
      send_to_kind: "location",
      send_to_location_id: home,
      send_to_set_by: "jyt",
    })
    const move = await fail(api.post(`/partners/production-runs/${again.data.swap.new_run_id}/send-to`, { location_id: null }, producer.headers))
    expect([move.status, move.data.message]).toEqual([400, "JYT set where these pieces go. Ask JYT to change it."])
    expect((await bills.retrievePurchaseBillJob(job.id)).production_run_id).toBe(again.data.swap.new_run_id)
    expect((await bills.listPurchaseBillAdjustments({ bill_id: took.data.bill.id })).length).toBe(adjBefore)
  })
})
