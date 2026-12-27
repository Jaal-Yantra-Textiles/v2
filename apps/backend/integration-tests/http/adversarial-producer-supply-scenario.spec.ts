/**
 * ADVERSARIAL round 2 — the producer's send-to and receive (#3111).
 *
 * Each test asserts what SHOULD happen. A test that showed a real bug is kept
 * as an `it.todo("BUG: …")` naming the file:line, with its repro beside it as
 * `it.skip` — the fixer removes `.skip` and it must pass.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-producer-supply-scenario.spec.ts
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

jest.setTimeout(240 * 1000)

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

  /** A producer hires a maker for 6 pieces through an estimate; the maker completes the run with 6 made. */
  const completedProducerRun = async () => {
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
        { verifyTransaction: (async (_t?: string, _m?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })) as any }
      )
      const [job] = await bills.listPurchaseBillJobs({ bill_id: took.data.bill.id })
      const runId = job.production_run_id as string
      for (const step of ["accept", "start", "finish"]) {
        await api.post(`/partners/production-runs/${runId}/${step}`, {}, maker.headers)
      }
      expect((await fail(api.post(`/partners/production-runs/${runId}/complete`, { produced_quantity: 6 }, maker.headers))).status).toBe(200)

      return { container, producer, maker, outsider, home, outsiderWh, runId }
  }

  describe("adversarial: the producer's send-to and receive", () => {
    it.todo(
      "BUG: a maker's transfer has no cap against what the run made — made 6, a transfer of 60 is accepted, and 6 + 6 more are both accepted. src/workflows/production-runs/create-production-run-transfer.ts:412 (transferQuantity, lib/goods-transfer-shipment.ts:121, takes any positive number)"
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("the maker cannot send more pieces than the run made, in one transfer or across several", async () => {
      const { producer, maker, home, runId } = await completedProducerRun()
      expect((await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: home }, producer.headers))).status).toBe(200)

      const tooMany = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 60, reason: "stock" }, maker.headers))
      const first = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 6, reason: "stock" }, maker.headers))
      expect(first.status).toBe(200)
      const second = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 6, reason: "stock" }, maker.headers))
      // eslint-disable-next-line no-console
      console.log(`[adversarial] made 6: send 60 → ${tooMany.status}; send 6 → ${first.status}; send 6 more → ${second.status}`)
      expect(tooMany.status).toBeGreaterThanOrEqual(400)
      expect(second.status).toBeGreaterThanOrEqual(400)
    })

    it.todo(
      'BUG: two transfers of 6 on a 6-piece run are both counted in — 12 recorded received for 6 made; the accepted-quantity cap is per transfer, not per run. src/workflows/production-runs/receive-goods-transfer.ts:196'
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("two transfers of a 6-piece run, both counted in, never put more than 6 pieces into the producer's books", async () => {
      const { producer, maker, home, runId, container } = await completedProducerRun()
      await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: home }, producer.headers))
      const ids: string[] = []
      for (let i = 0; i < 2; i++) {
        const r = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 6, reason: "stock" }, maker.headers))
        if (r.status === 200) ids.push(r.data.goods_transfer.transfer_id)
      }
      let counted = 0
      for (const id of ids) {
        const r = await fail(api.post(`/partners/production-runs/${runId}/transfers/${id}/receive`, { received_quantity: 6 }, producer.headers))
        if (r.status === 200) counted += Number(r.data.receipt.received_quantity)
      }
      const fulfilled: any = container.resolve("fullfilled_orders")
      const rows = await Promise.all(ids.map((id) => fulfilled.retrieveGoodsTransfer(id)))
      const received = rows.reduce((s: number, t: any) => s + Number(t.received_quantity ?? 0), 0)
      // eslint-disable-next-line no-console
      console.log(`[adversarial] transfers ${ids.length}; counted in ${counted}; recorded received ${received}`)
      expect(received).toBeLessThanOrEqual(6)
    })

    it.todo(
      "BUG: counting in 40 on a transfer of 4 records 6 received — capped at the run's accepted 6, never at what the transfer carried. src/workflows/production-runs/receive-goods-transfer.ts:196 (planTransferMove ignores transfer.quantity as a ceiling)"
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("counting in more than was sent records at most what was sent", async () => {
      const { producer, maker, home, runId, container } = await completedProducerRun()
      await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: home }, producer.headers))
      const sent = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 4, reason: "stock" }, maker.headers))
      expect(sent.status).toBe(200)
      const id = sent.data.goods_transfer.transfer_id
      const r = await fail(api.post(`/partners/production-runs/${runId}/transfers/${id}/receive`, { received_quantity: 40 }, producer.headers))
      const row = await (container.resolve("fullfilled_orders") as any).retrieveGoodsTransfer(id)
      // eslint-disable-next-line no-console
      console.log(`[adversarial] sent 4, counted 40 → ${r.status}, receipt ${r.data?.receipt?.received_quantity}, row ${row.received_quantity}`)
      expect(r.status >= 400 || Number(row.received_quantity) <= 4).toBe(true)
    })

    it.todo(
      "BUG (low): send-to accepts JYT's core warehouse when it is linked to the producer by mistake — partner inventory (#3118) excludes core locations, send-to does not. src/lib/producer-run-access.ts:39 (partnerOwnLocationIds)"
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("JYT's own warehouse, linked to the producer by mistake, is not a send-to choice", async () => {
      const { producer, runId, container } = await completedProducerRun()
      const jyt = await warehouse(producer.id, "JYT Dharamshala")
      // setup: mark it JYT's core warehouse.
      await (container.resolve("location_ownership") as any).createLocationOwnerships({ stock_location_id: jyt, is_core: true })
      const r = await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: jyt }, producer.headers))
      // eslint-disable-next-line no-console
      console.log(`[adversarial] send-to JYT core → ${r.status}`)
      expect(r.status).toBeGreaterThanOrEqual(400)
    })

    it("a second producer — a partner with their own producer plan — cannot point or receive someone else's run", async () => {
      const { maker, home, runId, producer } = await completedProducerRun()
      await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: home }, producer.headers))
      const sent = await fail(api.post(`/partners/production-runs/${runId}/transfers`, { quantity: 6, reason: "stock" }, maker.headers))
      const rival = await login("rival")
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({ name: `Rival ${rival.id}`, slug: `rival-${rival.id.toLowerCase()}`, price: 2000, currency_code: "inr", features: { producer: true } })
      await plans.createPartnerSubscriptions({ partner_id: rival.id, plan_id: plan.id, status: "active", current_period_start: new Date() })
      const rivalWh = await warehouse(rival.id, "Rival")
      expect((await fail(api.get(`/partners/production-runs/${runId}/send-to`, rival.headers))).status).toBe(404)
      expect((await fail(api.post(`/partners/production-runs/${runId}/send-to`, { location_id: rivalWh }, rival.headers))).status).toBe(404)
      expect(
        (await fail(api.post(`/partners/production-runs/${runId}/transfers/${sent.data.goods_transfer.transfer_id}/receive`, {}, rival.headers))).status
      ).toBe(404)
    })
  })
})
