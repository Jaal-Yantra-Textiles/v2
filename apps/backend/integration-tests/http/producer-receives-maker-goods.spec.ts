/**
 * The shared producer ↔ maker flow, last hop: the maker's finished pieces
 * reach the PRODUCER. Before this there was no partner door for it — only JYT
 * staff could set where a run's goods go, or receive them.
 *
 *  - the producer points the maker's run at one of their own warehouses
 *    (`POST /partners/production-runs/:id/send-to`); not someone else's;
 *  - the maker sends the pieces there (`POST .../transfers`), and cannot send
 *    them elsewhere;
 *  - the producer counts them in (`POST .../transfers/:transferId/receive`):
 *    the transfer is delivered, a second (or simultaneous) receipt moves
 *    nothing and returns the first, the maker is told;
 *  - the maker, an outsider, or a transfer not coming to the producer: 404.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/producer-receives-maker-goods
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

  it("the producer points the run home, the maker sends, the producer counts them in — once", async () => {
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
    for (const step of ["accept", "start", "finish"]) {
      await api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers)
    }
    expect((await fail(api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 6 }, maker.headers))).status).toBe(200)

    // Where the pieces go: the producer's own warehouse, never someone else's; nobody else may set it.
    expect((await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: outsiderWh }, producer.headers))).status).toBe(400)
    expect((await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: home }, maker.headers))).status).toBe(404)
    expect((await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: home }, outsider.headers))).status).toBe(404)
    const set = await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: home }, producer.headers))
    expect(set.status).toBe(200)
    expect(set.data).toMatchObject({ send_to_kind: "location", send_to_location_id: home, changed: true })

    // The maker sends them; elsewhere is refused.
    expect((await fail(api.post(`/partners/production-runs/${runId}/transfers`, { to_location_id: outsiderWh, quantity: 6 }, maker.headers))).status).toBe(400)
    const sent = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 6, reason: "stock" }, maker.headers))
    expect(sent.status).toBe(200)
    const transfer = { ...sent.data.goods_transfer, id: sent.data.goods_transfer.transfer_id as string }
    expect(transfer.to_location_id).toBe(home)

    // The producer sees the hop; the outsider does not.
    expect((await fail(api.get(`/partners/production-runs/${runId}/transfers`, producer.headers))).data.goods_transfers.map((t: any) => t.id)).toContain(transfer.id)
    expect((await fail(api.get(`/partners/production-runs/${runId}/transfers`, outsider.headers))).status).toBe(404)

    const receive = (who: any, body: any = {}) =>
      fail(api.post(`/partners/production-runs/${runId}/transfers/${transfer.id}/receive`, body, who.headers))
    expect((await receive(maker)).status).toBe(404)
    expect((await receive(outsider)).status).toBe(404)

    // A double tap: both answer, the goods are received once.
    const [a, b] = await Promise.all([receive(producer, { received_quantity: 6 }), receive(producer, { received_quantity: 6 })])
    expect([a.status, b.status]).toEqual([200, 200])
    expect([a.data.receipt.already_received, b.data.receipt.already_received].sort()).toEqual([false, true])
    const fulfilled: any = container.resolve("fullfilled_orders")
    const after = await fulfilled.retrieveGoodsTransfer(transfer.id)
    expect(after).toMatchObject({ status: "delivered" })
    expect(Number(after.received_quantity)).toBe(6)
    const again = await receive(producer)
    expect(again.data.receipt).toMatchObject({ already_received: true, received_quantity: 6, moved: false })

    // The maker hears it, once.
    const n: any = container.resolve(Modules.NOTIFICATION)
    const until = async () => {
      for (let i = 0; i < 40; i++) {
        const rows: any[] = await n.listNotifications({ receiver_id: maker.id, trigger_type: "producer_received_goods" }, { take: 10 })
        if (rows.length) return rows
        await new Promise((r) => setTimeout(r, 250))
      }
      return []
    }
    const heard = await until()
    expect(heard.filter((r) => r.channel === "feed")).toHaveLength(1)

    // #3131 r2 — JYT's own warehouse, linked to the producer by mistake, is never theirs to send to.
    // setup: the link and JYT's core mark (no partner route makes either).
    const jytWh = await warehouse(producer.id, "JYT Dharamshala")
    await (getContainer().resolve("location_ownership") as any).createLocationOwnerships({ stock_location_id: jytWh, is_core: true })
    expect((await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: jytWh }, producer.headers))).status).toBe(400)
    const choices = await fail(api.get(`/partners/production-runs/${runId}/send-to`, producer.headers))
    expect(choices.status).toBe(200)
    expect(JSON.stringify(choices.data)).not.toContain(jytWh)
    expect(JSON.stringify(choices.data)).toContain(home)
  })
})
