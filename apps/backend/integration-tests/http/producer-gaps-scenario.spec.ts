/**
 * #3109's producer gaps, closed:
 *
 *  - a maker who STALLS: the producer may ask JYT to replace them once the job
 *    has had no progress for 10 days — not before, once per run, never the maker;
 *  - where the pieces go: with no destination set, a producer's job goes only
 *    to the producer's own warehouse, and never more pieces than were made;
 *  - a hop that never got booked can be cancelled by the maker or the producer
 *    (not an outsider, never a booked one), which frees the pieces again;
 *  - a carrier booking that FAILS cancels its own draft, so it blocks nothing.
 *
 * (The fourth gap — stage 2 waiting on a declined stage 1 — is held and
 * re-pointed by #3110, tested in producer-money-hardening.spec.ts.)
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-gaps-scenario
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser } from "../helpers/create-admin-user"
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

  it("stall, destination, piece cap, cancelling a draft and a failed booking", async () => {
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
    const transfers: any = container.resolve("fullfilled_orders")
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    for (const step of ["accept", "start"]) {
      await api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers)
    }

    // ── Stall: not before 10 quiet days; then once; never by the maker or an outsider.
    const ask = (who: any) => fail(api.post(`/partners/production-runs/${runId}/request-replacement`, { reason: "No word for a week" }, who.headers))
    expect((await ask(producer)).status).toBe(400)
    await pg.raw(`update production_runs set updated_at = now() - interval '11 days' where id = ?`, [runId])
    expect((await ask(maker)).status).toBe(404)
    expect((await ask(outsider)).status).toBe(404)
    const asked = await ask(producer)
    expect(asked.status).toBe(200)
    expect(asked.data).toMatchObject({ requested: true, already: false })
    expect((await ask(producer)).data).toMatchObject({ requested: true, already: true })
    const acts: any[] = await runs.listProductionRunActivities({ production_run_id: runId, kind: "maker_replacement_requested" })
    expect(acts).toHaveLength(1)
    const run = await runs.retrieveProductionRun(runId)
    expect(run.status).toBe("in_progress") // nothing about the run changes; staff decide

    // ── Photos: the producer who hired the maker may put photos on the run (founder 2026-12-28), an outsider may not.
    const filed = async (who: any, name: string) =>
      (await api.post("/partners/media", { url: `https://cdn.test/partners/${name}`, name, mime_type: "image/jpeg", size: 1234 }, who.headers)).data
        .media_file.id as string
    const producerPhoto = await filed(producer, "producer-check.jpg")
    const viaLibrary = await fail(
      api.post(`/partners/media/${producerPhoto}/attach`, { target_type: "production_run", target_id: runId }, producer.headers)
    )
    expect([200, 201]).toContain(viaLibrary.status)
    const viaRun = await fail(
      api.post(`/partners/production-runs/${runId}/media/attach`, { media_files: [{ url: "https://cdn.test/partners/producer-2.jpg" }] }, producer.headers)
    )
    expect(viaRun.status).toBe(200)
    const outsiderPhoto = await filed(outsider, "outsider.jpg")
    expect(
      (await fail(api.post(`/partners/media/${outsiderPhoto}/attach`, { target_type: "production_run", target_id: runId }, outsider.headers))).status
    ).toBe(404)
    expect(
      (await fail(api.post(`/partners/production-runs/${runId}/media/attach`, { media_files: [{ url: "https://cdn.test/x.jpg" }] }, outsider.headers))).status
    ).toBe(404)
    // The maker still can.
    expect(
      (await fail(api.post(`/partners/production-runs/${runId}/media/attach`, { media_files: [{ url: "https://cdn.test/partners/maker.jpg" }] }, maker.headers))).status
    ).toBe(200)

    await api.post(`/partners/production-runs/${runId}/finish`, {}, maker.headers)
    expect((await fail(api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 6 }, maker.headers))).status).toBe(200)

    // ── Destination with nothing set: never an outsider's warehouse.
    const send = (body: any, who: any = maker) => fail(api.post(`/partners/production-runs/${runId}/transfers`, body, who.headers))
    expect((await send({ to_location_id: outsiderWh, quantity: 6 })).status).toBe(400)

    // ── A failed booking cancels its own draft and blocks nothing.
    const failed = await send({ to_location_id: home, quantity: 6, carrier: "no-such-carrier" })
    expect(failed.status).toBeGreaterThanOrEqual(400)
    const rows: any[] = await transfers.listGoodsTransfers({ production_run_id: runId })
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe("cancelled")
    expect(rows[0].metadata?.booking_failed?.message).toBeTruthy()

    // ── Producer's own warehouse: fine, up to the pieces made.
    expect((await send({ to_location_id: home, quantity: 60 })).status).toBe(400) // 6 made: never 60
    const first = await send({ to_location_id: home, quantity: 4 })
    expect(first.status).toBe(200)
    const tooMany = await send({ to_location_id: home, quantity: 3 })
    expect(tooMany.status).toBe(400)
    expect(tooMany.data.message).toMatch(/Only 2 more/)

    // ── Cancelling a hop that never got booked: maker or producer, never an outsider.
    const firstId = first.data.goods_transfer.transfer_id as string
    const del = (who: any, id = firstId) => fail(api.delete(`/partners/production-runs/${runId}/transfers/${id}`, who.headers))
    expect((await del(outsider)).status).toBe(404)
    const cancelled = await del(producer)
    expect(cancelled.status).toBe(200)
    expect(cancelled.data.goods_transfer.status).toBe("cancelled")
    expect((await del(maker)).data.message).toBe("Already cancelled")

    // The pieces are free again: all 6 can go.
    const all = await send({ to_location_id: home, quantity: 6 })
    expect(all.status).toBe(200)
    expect((await send({ to_location_id: home, quantity: 1 })).data.message).toMatch(/All 6 pieces/)

    // A booked hop cannot be cancelled here.
    const allId = all.data.goods_transfer.transfer_id as string
    await transfers.updateGoodsTransfers({ id: allId, status: "in_transit" })
    expect((await del(maker, allId)).status).toBe(400)
  })
})
