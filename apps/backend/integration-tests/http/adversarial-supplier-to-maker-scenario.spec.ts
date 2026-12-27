/**
 * ADVERSARIAL round 2 — a supplier delivering straight to a maker (#3119).
 *
 * Each test asserts what SHOULD happen. A test that showed a real bug is kept
 * as an `it.todo("BUG: …")` naming the file:line, its repro as `it.skip`.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-supplier-to-maker-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createCapabilityRateWorkflow } from "../../src/workflows/partner/capability-rates"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `s2m-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `${tag} ${unique}`, handle: `s2m-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    const id = res.data.partner.id as string
    await (getContainer().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
    return { id, name: res.data.partner.name as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }

  const makeProducer = async (partnerId: string) => {
    const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
    for (const s of await plans.listPartnerSubscriptions({ partner_id: partnerId, status: "active" })) {
      await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
    }
    const plan = await plans.createPartnerPlans({
      name: `Producer plan ${partnerId}`,
      slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
      price: 2000,
      currency_code: "inr",
      features: { producer: true },
    })
    await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
  }

  const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
  const payBill = async (billId: string) => {
    const rows = await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillPayments({ bill_id: billId, status: "pending" })
    expect(rows).toHaveLength(1)
    const body = { status: "success", udf1: `pbill:${rows[0].id}`, txnid: `T-${rows[0].id}` }
    const out = await processPayuLinkWebhook(getContainer(), body, { verifyTransaction: payuPaid as any })
    expect(out.completed).toBe(true)
    return body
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

  /** sila buys 4.8 m from Woven for maker B's paid stitching job and pays for it; nothing is sent yet. */
  const paidDeliveryToMaker = async () => {
      const container = getContainer()
      await ensureHouseStoreRegion(container)
      await createAdminUser(container)
      const admin = await getAuthHeaders(api)
      const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
      for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped", "partner-line-partial"]) {
        await fail(
          api.post(
            "/admin/task-templates",
            {
              name,
              description: `${name} template`,
              priority: "medium",
              estimated_duration: 30,
              eventable: true,
              notifiable: true,
              metadata: { workflow_type: "partner_assignment" },
            },
            admin
          )
        )
      }

      const sila = await login("Sila")
      await makeProducer(sila.id)
      const woven = await login("Woven")
      const makerB = await login("MakerB")
      const outsider = await login("Outsider")
      await createCapabilityRateWorkflow(container).run({
        input: {
          partner_id: makerB.id,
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

      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      const warehouse = async (partnerId: string, name: string, city: string) => {
        const id = (
          await adminPost("/admin/stock-locations", {
            name: `${name} ${partnerId.slice(-6)}`,
            address: { address_1: `1 ${name} Road`, city, country_code: "in" },
          })
        ).stock_location.id as string
        await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
        return id
      }
      const silaHome = await warehouse(sila.id, "Sila", "Dharamshala")
      const wovenHome = await warehouse(woven.id, "Woven", "Varanasi")
      const bHome = await warehouse(makerB.id, "MakerB", "Jaipur")
      await warehouse(outsider.id, "Outsider", "Delhi")
      // Who owns which warehouse, as the consumption apply reads it: one JYT
      // warehouse of our own; the partners' are theirs.
      const jytHome = (await adminPost("/admin/stock-locations", { name: `JYT ${Date.now().toString(36)}` })).stock_location.id as string
      await adminPost("/admin/location-ownership", { stock_location_id: jytHome, is_core: true })
      for (const loc of [silaHome, wovenHome, bHome]) {
        await adminPost("/admin/location-ownership", { stock_location_id: loc, is_core: false })
      }

      const silk = (await adminPost("/admin/inventory-items", { title: "Matka silk", sku: `matka-${Date.now().toString(36)}` }))
        .inventory_item.id as string
      const inventory: any = container.resolve(Modules.INVENTORY)
      await inventory.createInventoryLevels([{ inventory_item_id: silk, location_id: wovenHome, stocked_quantity: 100 }])
      const level = async (loc: string) => {
        const [l] = await inventory.listInventoryLevels({ inventory_item_id: silk, location_id: loc })
        return { stocked: Number(l?.stocked_quantity ?? 0), reserved: Number(l?.reserved_quantity ?? 0) }
      }

      // ── sila's design and maker B's paid stitching job ───────────────────
      const design = async (who: any, name: string) =>
        (await api.post("/partners/designs", { name, description: "silk top", design_type: "Original", priority: "High" }, who.headers)).data
          .design.id as string
      const designId = await design(sila, "Matka silk top")
      const otherDesign = await design(outsider, "Not sila's")

      const req = (
        await api.post(`/partners/designs/${designId}/estimate-requests`, { maker_ids: [makerB.id], facets: { technique: "stitching", quantity: 4 } }, sila.headers)
      ).data.estimate_request
      await api.post(`/partners/inquiries/${req.id}/submit`, { verdict: "can_make", unit_price: 900 }, makerB.headers)
      const accepted = await api.post(
        `/partners/designs/${designId}/estimate-requests/${req.id}/accept`,
        { response_id: req.estimates[0].response_id, payment_mode: "full" },
        sila.headers
      )
      await payBill(accepted.data.bill.id)
      const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
      const runs: any = container.resolve("production_runs")
      const [job] = await bills.listPurchaseBillJobs({ bill_id: accepted.data.bill.id })
      const runId = job.production_run_id as string
      expect(await runs.retrieveProductionRun(runId)).toMatchObject({ partner_id: makerB.id, status: "sent_to_partner" })

      // ── refusals ─────────────────────────────────────────────────────────
      const line = (qty: number) => [{ inventory_item_id: silk, quantity: qty, price: 1000 }]
      const buy = (deliver_to: any, qty = 4.8, who = sila) =>
        fail(api.post("/partners/purchases", { supplier_partner_id: woven.id, order_lines: line(qty), deliver_to }, who.headers))

      const notOnJob = await buy({ maker_partner_id: outsider.id, design_id: designId })
      expect(notOnJob.status).toBe(404)
      expect(notOnJob.data.message).toMatch(/no open job of yours on this design/)
      const notMine = await buy({ maker_partner_id: makerB.id, design_id: otherDesign })
      // The shared design-owner check answers NOT_ALLOWED (400) in plain words.
      expect(notMine.status).toBe(400)
      expect(notMine.data.message).toMatch(/only modify designs you created/)
      const notARun = await buy({ maker_partner_id: makerB.id, design_id: designId, run_id: "prod_run_not_real" })
      expect(notARun.status).toBe(404)

      // ── a double tap makes one order ─────────────────────────────────────
      const [first, second] = await Promise.all([
        buy({ maker_partner_id: makerB.id, design_id: designId }),
        buy({ maker_partner_id: makerB.id, design_id: designId }),
      ])
      expect([first.status, second.status].sort()).toEqual([200, 201])
      expect(first.data.purchase.id).toBe(second.data.purchase.id)
      const orderId = first.data.purchase.id as string
      expect(first.data.purchase).toMatchObject({
        status: "Pending",
        total_price: 4800,
        deliver_to: { maker_partner_id: makerB.id, maker_name: makerB.name, production_run_id: runId },
      })
      const forRun = await bills.listInventoryOrders({ for_production_run_id: runId })
      expect(forRun).toHaveLength(1)
      expect(forRun[0]).toMatchObject({ buyer_partner_id: sila.id, supplier_partner_id: woven.id, deliver_to_partner_id: makerB.id })

      const incoming = async (who: any) => (await api.get("/partners/incoming-deliveries", who.headers)).data
      const listedFor = async (who: any) => JSON.stringify(await incoming(who)).includes(orderId)
      // Unpaid: not on maker B's screen yet, and never on sila's.
      expect(await listedFor(makerB)).toBe(false)
      expect(await listedFor(sila)).toBe(false)

      // ── sila pays; the order goes to Woven; maker B is told once ─────────
      const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, sila.headers)).data.bill
      const paidBody = await payBill(bill.id)
      // A repeat PayU webhook sends nothing twice.
      await processPayuLinkWebhook(container, paidBody, { verifyTransaction: payuPaid as any })

      const notes: any = container.resolve(Modules.NOTIFICATION)
      const feedFor = async (partnerId: string, trigger: string) =>
        (await notes.listNotifications({ channel: "feed", receiver_id: partnerId }, { take: 200 })).filter(
          (n: any) => n.trigger_type === trigger && n.resource_id === orderId
        )
      const coming = await feedFor(makerB.id, "supplier_to_maker_coming")
      expect(coming).toHaveLength(1)
      expect(coming[0].data.description).toMatch(new RegExp(`Fabric is coming to you from ${woven.name} for "Matka silk top"`))
      expect(coming[0].data.url).toBe(`/orders/incoming/${orderId}/receive`)

      // Woven sees maker B's name and city — not sila's warehouse.
      const wovenView = (await api.get(`/partners/inventory-orders/${orderId}`, woven.headers)).data.inventoryOrder
      expect(wovenView.ship_to).toEqual({ name: makerB.name, city: "Jaipur", is_maker: true })
      expect(JSON.stringify(wovenView)).not.toContain(silaHome)
      expect(JSON.stringify(wovenView)).not.toContain("Dharamshala")

    const lineId = wovenView.order_lines[0].id as string
    return { container, admin, sila, woven, makerB, outsider, runId, orderId, lineId, level, bHome, wovenHome, notes, feedFor }
  }

  describe("adversarial: a supplier delivering straight to a maker", () => {
    it.todo(
      "BUG: the receiving maker can count in more than the supplier sent — Woven sends 2 m of 4.8 m (Woven 100→98), maker B counts 4.8 → maker stock 4.8 and 4.8 reserved: 2.8 m appear from nothing, and 'received' drives what Woven may bill. The over-receipt guard checks ordered − received, never what was dispatched (likely older than #3119, newly reachable partner-to-partner). src/workflows/inventory_orders/lib/plan-inventory-order-receipt.ts:177 (outstandingOn :119)"
    )
    // Repro: remove `.skip` once fixed — it must pass.
    it.skip("the maker cannot count in more than the supplier actually sent", async () => {
      const s = await paidDeliveryToMaker()
      expect((await api.post(`/partners/inventory-orders/${s.orderId}/start`, {}, s.woven.headers)).status).toBe(200)
      // Woven sends only 2 m of the 4.8 m ordered.
      const sent = await fail(api.post(`/partners/inventory-orders/${s.orderId}/complete`, { lines: [{ order_line_id: s.lineId, quantity: 2 }] }, s.woven.headers))
      expect(sent.status).toBe(200)
      const r = await fail(
        api.post(`/partners/incoming-deliveries/${s.orderId}/receive`, { lines: [{ order_line_id: s.lineId, quantity: 4.8 }] }, s.makerB.headers)
      )
      const atMaker = await s.level(s.bHome)
      // eslint-disable-next-line no-console
      console.log(`[adversarial] sent 2 of 4.8, maker counts 4.8 → ${r.status}; maker stock ${JSON.stringify(atMaker)}; woven ${JSON.stringify(await s.level(s.wovenHome))}`)
      expect(r.status >= 400 || atMaker.stocked <= 2).toBe(true)
    })

    it("a job cancelled while the cloth is on its way: the maker's count-in holds nothing for it, and the producer is told", async () => {
      const s = await paidDeliveryToMaker()
      await api.post(`/partners/inventory-orders/${s.orderId}/start`, {}, s.woven.headers)
      await api.post(`/partners/inventory-orders/${s.orderId}/complete`, { lines: [{ order_line_id: s.lineId, quantity: 4.8 }] }, s.woven.headers)
      // JYT cancels maker B's job while the cloth is in transit.
      const cancel = await fail(api.post(`/admin/production-runs/${s.runId}/cancel`, { reason: "buyer withdrew" }, s.admin))
      expect(cancel.status).toBeLessThan(300)
      const r = await fail(
        api.post(`/partners/incoming-deliveries/${s.orderId}/receive`, { lines: [{ order_line_id: s.lineId, quantity: 4.8 }] }, s.makerB.headers)
      )
      expect(r.status).toBe(200)
      let lvl = await s.level(s.bHome)
      for (let i = 0; i < 20 && lvl.stocked === 0; i++) {
        await new Promise((res) => setTimeout(res, 250))
        lvl = await s.level(s.bHome)
      }
      await new Promise((res) => setTimeout(res, 1500))
      lvl = await s.level(s.bHome)
      const told = (await s.notes.listNotifications({ channel: "feed", receiver_id: s.sila.id }, { take: 200 })).filter(
        (n: any) => n.trigger_type === "supplier_to_maker_received" && n.resource_id === s.orderId
      )
      // eslint-disable-next-line no-console
      console.log(`[adversarial] cancelled job, count-in → maker stock ${JSON.stringify(lvl)}; producer told: ${told.map((n: any) => n.data?.title).join(" | ")}`)
      expect(lvl).toEqual({ stocked: 4.8, reserved: 0 })
      expect(told).toHaveLength(1)
      expect(told[0].data.title).toBe("Fabric reached a maker whose job has ended")
    })
  })
})
