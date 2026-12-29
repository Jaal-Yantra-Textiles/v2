/**
 * #2935 — a producer's job in stages: maker A stitches, maker B embroiders.
 *
 * Proves, over HTTP:
 *  - an estimate request can come AFTER another on the same design, and only
 *    one of the producer's own;
 *  - the later stage cannot be accepted before the earlier one is a paid job;
 *  - once paid, maker B's run WAITS (`approved`, depends on maker A's run) —
 *    it is not sent at once;
 *  - maker A finishing is not enough: B waits for the pieces;
 *  - maker A hands the pieces to B (destination resolved to B's own warehouse,
 *    never the caller's choice); a second live handover is refused;
 *  - B confirms receipt → B's job starts (`sent_to_partner`);
 *  - outsiders get 404s on every stage route;
 *  - the producer lends design material from their warehouse to B's job; B
 *    counts it in and the stock moves to B's warehouse.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/partner-estimate-stages
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { runPayableOffer } from "../../src/workflows/production-runs/lib/run-payable"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `stage-${unique}@jyt.test`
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
    await plans.createPartnerSubscriptions({
      partner_id: partnerId,
      plan_id: plan.id,
      status: "active",
      current_period_start: new Date(),
    })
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

  // PayU's own record of a genuine txn carries the udf1 it was paid against.
  const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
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

  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  it("stitching then embroidery: B waits for A's pieces, A hands them over, B receives, B's job starts; material follows", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data

    const producer = await login("producer")
    await makeProducer(producer.id)
    const makerA = await login("stitcher")
    const makerB = await login("embroiderer")
    const outsider = await login("outsider")
    await rate(makerA.id, "stitching")
    await rate(makerB.id, "hand_embroidery")

    // Each maker (and the producer) has one warehouse of their own.
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const warehouse = async (partnerId: string, name: string) => {
      const id = (await adminPost("/admin/stock-locations", { name: `${name} ${partnerId.slice(-6)}` })).stock_location.id as string
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
      return id
    }
    const producerHome = await warehouse(producer.id, "Producer")
    await warehouse(makerA.id, "Stitcher")
    const bHome = await warehouse(makerB.id, "Embroiderer")

    const designId = (
      await api.post(
        "/partners/designs",
        { name: "Matka silk top", description: "two stages", design_type: "Original", priority: "High" },
        producer.headers
      )
    ).data.design.id as string

    const ask = (body: any) =>
      fail(api.post(`/partners/designs/${designId}/estimate-requests`, body, producer.headers))
    const r1 = (await ask({ maker_ids: [makerA.id], facets: { technique: "stitching", quantity: 6 } })).data
      .estimate_request
    // Not one of the producer's own requests → refused.
    const bogus = await ask({
      maker_ids: [makerB.id],
      facets: { technique: "hand_embroidery", quantity: 6 },
      after_request_id: "dinq_not_mine",
    })
    expect(bogus.status).toBe(400)
    expect(bogus.data.message).toMatch(/earlier stage/)
    const r2res = await ask({
      maker_ids: [makerB.id],
      facets: { technique: "hand_embroidery", quantity: 6 },
      after_request_id: r1.id,
    })
    expect(r2res.status).toBe(201)
    const r2 = r2res.data.estimate_request
    expect(r2.after_request_id).toBe(r1.id)

    await api.post(`/partners/inquiries/${r1.id}/submit`, { verdict: "can_make", unit_price: 780 }, makerA.headers)
    await api.post(`/partners/inquiries/${r2.id}/submit`, { verdict: "can_make", unit_price: 1500 }, makerB.headers)

    const accept = (req: any, mode: any = { payment_mode: "full" }) =>
      fail(
        api.post(
          `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
          { response_id: req.estimates[0].response_id, ...mode },
          producer.headers
        )
      )

    // The later stage cannot be taken before the earlier one is a job.
    const early = await accept(r2)
    expect(early.status).toBe(400)
    expect(early.data.message).toMatch(/earlier stage first/)

    const a1 = await accept(r1)
    expect(a1.status).toBe(201)
    await payBill(a1.data.bill.id)

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const runs: any = container.resolve("production_runs")
    const [jobA] = await bills.listPurchaseBillJobs({ bill_id: a1.data.bill.id })
    const runA = await runs.retrieveProductionRun(jobA.production_run_id)
    expect(runA).toMatchObject({ partner_id: makerA.id, status: "sent_to_partner" })

    const a2 = await accept(r2)
    expect(a2.status).toBe(201)
    await payBill(a2.data.bill.id)
    const [jobB] = await bills.listPurchaseBillJobs({ bill_id: a2.data.bill.id })
    let runB = await runs.retrieveProductionRun(jobB.production_run_id)
    // Paid, but WAITING for A's pieces — not sent at once.
    expect(runB).toMatchObject({ partner_id: makerB.id, status: "approved", depends_on_run_ids: [runA.id] })
    expect(runB.metadata).toMatchObject({ source: "partner.estimate_accepted", stage: { after_run_id: runA.id } })

    const stageOf = (runId: string, who: any) => fail(api.get(`/partners/production-runs/${runId}/stage`, who.headers))
    let stageB = (await stageOf(runB.id, makerB)).data.stage
    expect(stageB).toMatchObject({ waiting: true, waiting_on: [{ run_id: runA.id, reason: "not_finished" }] })
    // The producer sees it too; an outsider does not.
    expect((await stageOf(runB.id, producer)).data.stage.viewer_role).toBe("producer")
    expect((await stageOf(runB.id, outsider)).status).toBe(404)
    // A's stage knows who it hands on to.
    expect((await stageOf(runA.id, makerA)).data.stage.next_stages).toEqual([
      expect.objectContaining({ run_id: runB.id, maker: expect.objectContaining({ id: makerB.id }) }),
    ])

    // Maker A does the stitching.
    await api.post(`/partners/production-runs/${runA.id}/accept`, {}, makerA.headers)
    await api.post(`/partners/production-runs/${runA.id}/start`, {}, makerA.headers)
    await api.post(`/partners/production-runs/${runA.id}/finish`, {}, makerA.headers)
    const done = await api.post(`/partners/production-runs/${runA.id}/complete`, { produced_quantity: 6 }, makerA.headers)
    expect(done.data.production_run.status).toBe("completed")

    // Finished is not enough: the pieces are not with B yet.
    await new Promise((r) => setTimeout(r, 1500))
    runB = await runs.retrieveProductionRun(runB.id)
    expect(runB.status).toBe("approved")
    stageB = (await stageOf(runB.id, makerB)).data.stage
    expect(stageB.waiting_on).toEqual([{ run_id: runA.id, reason: "not_received" }])

    // Only A (or the producer) can hand A's pieces on.
    const handover = (who: any) =>
      fail(api.post(`/partners/production-runs/${runA.id}/stage/handover`, { notes: "6 tops, by hand" }, who.headers))
    expect((await handover(makerB)).status).toBe(404)
    const sent = await handover(makerA)
    expect(sent.status).toBe(201)
    expect(sent.data).toMatchObject({ next_stage_run_id: runB.id, handover: { to_location_id: bHome, quantity: 6 } })
    // The hop names the place it goes to, never only its id.
    const hops = (await api.get(`/partners/production-runs/${runA.id}/transfers`, makerA.headers)).data.goods_transfers
    const [place] = await container.resolve(Modules.STOCK_LOCATION).listStockLocations({ id: bHome })
    expect(place.name).toBeTruthy()
    expect(hops).toHaveLength(1)
    expect(hops[0]).toMatchObject({ to_location_id: bHome, to_location_name: place.name })
    // A waiting maker can read their run before its order is theirs to open.
    const waitingRun = (await api.get(`/partners/production-runs/${runB.id}`, makerB.headers)).data.production_run
    expect(waitingRun).toMatchObject({ id: runB.id, status: "approved" })
    // A second live handover would ship the same pieces twice.
    const twice = await handover(makerA)
    expect(twice.status).toBe(400)
    expect(twice.data.message).toMatch(/already on their way/)

    stageB = (await stageOf(runB.id, makerB)).data.stage
    expect(stageB.incoming).toHaveLength(1)
    const transferId = stageB.incoming[0].id as string

    // Only B (or the producer) receives.
    const receive = (who: any) =>
      fail(api.post(`/partners/production-runs/${runB.id}/stage/receive`, { transfer_id: transferId }, who.headers))
    expect((await receive(makerA)).status).toBe(404)
    const got = await receive(makerB)
    expect(got.status).toBe(200)
    expect(got.data.received).toMatchObject({ status: "delivered", received_quantity: 6 })
    expect(got.data.release).toMatchObject({ run_id: runB.id, result: "dispatched" })

    runB = await runs.retrieveProductionRun(runB.id)
    expect(runB.status).toBe("sent_to_partner")
    // Receiving twice is refused (it would count the pieces twice).
    expect((await receive(makerB)).status).toBe(400)

    // A is paid for what A handed over (founder, 2026-12-28). By hand there is
    // no courier to blame, so B's count decides: all 6 arrived, so A's job pays
    // its whole figure.
    const countedA = await runs.retrieveProductionRun(runA.id)
    expect(countedA.arrived_quantity).toBe(6)
    expect(countedA.handed_over_quantity).toBe(6)
    const offerA = runPayableOffer(countedA)
    expect(offerA).toMatchObject({ quantity: 6, quantity_basis: "handed_over", payable: true })
    expect(offerA.amount).toBe(Number(countedA.partner_cost_estimate))

    // ── The producer's material follows the job ──────────────────────────
    const item = (await adminPost("/admin/inventory-items", { title: "Matka silk", sku: `matka-${runB.id.slice(-8)}` }))
      .inventory_item.id as string
    await adminPost(`/admin/inventory-items/${item}/location-levels`, { location_id: producerHome, stocked_quantity: 10 })
    await adminPost(`/admin/designs/${designId}/inventory`, { inventoryIds: [item] })

    const lend = (body: any, who = producer) =>
      fail(api.post(`/partners/designs/${designId}/material-handoffs`, body, who.headers))
    const tooMuch = await lend({ run_id: runB.id, inventory_item_id: item, quantity: 11 })
    expect(tooMuch.status).toBe(400)
    expect(tooMuch.data.message).toMatch(/Only 10/)
    // Not the producer's design → refused.
    expect((await lend({ run_id: runB.id, inventory_item_id: item, quantity: 1 }, makerB)).status).toBeGreaterThanOrEqual(400)

    const lent = await lend({ run_id: runB.id, inventory_item_id: item, quantity: 3, return_leftovers: true })
    expect(lent.status).toBe(201)
    expect(lent.data.material_handoff).toMatchObject({
      from_location_id: producerHome,
      to_location_id: bHome,
      for_production_run_id: runB.id,
      status: "in_transit",
    })

    stageB = (await stageOf(runB.id, makerB)).data.stage
    expect(stageB.materials_incoming).toHaveLength(1)
    const counted = await fail(
      api.post(
        `/partners/production-runs/${runB.id}/stage/receive-material`,
        { transfer_id: lent.data.material_handoff.id },
        makerB.headers
      )
    )
    expect(counted.status).toBe(200)
    expect(counted.data.received).toMatchObject({ moved: true, quantity: 3 })

    const inventory: any = container.resolve(Modules.INVENTORY)
    const level = async (loc: string) =>
      Number((await inventory.listInventoryLevels({ inventory_item_id: item, location_id: loc }))[0]?.stocked_quantity ?? 0)
    expect(await level(producerHome)).toBe(7)
    expect(await level(bHome)).toBe(3)

    // Wait out the async completion subscribers so they don't bleed into other suites.
    await until(
      async () => (await bills.listPurchaseBillJobs({ id: jobA.id }))[0],
      (j: any) => !!j.quality_check_task_id && j.quality_check_task_id !== "claiming"
    )
  })
})
