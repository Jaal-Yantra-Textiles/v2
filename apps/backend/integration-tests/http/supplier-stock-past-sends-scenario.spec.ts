/**
 * #3103 / founder 2026-12-28 — "correct it": supplier sales made before #3132
 * never came off the supplier's warehouse. The
 * `correct-supplier-stock-for-past-sends` maintenance job takes them now.
 *
 * Woven stocks 100 m and made two 3 m sales before #3132. A dry run shows the
 * warehouse going to 94 and changes nothing; apply takes it to 94 and marks
 * both sends; a second apply takes nothing. Real routes for the purchases and
 * sends; the only service writes put the two sends back as the pre-#3132 code
 * left them (no route can make an old send), commented where they happen.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath integration-tests/http/supplier-stock-past-sends-scenario.spec.ts
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  const login = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `ssp-${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `${tag} ${unique}`, handle: `ssp-${unique}`, admin: { email, first_name: "T", last_name: "P" } },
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

  const fail = (p: Promise<any>) => p.catch((e) => e.response)

  it("two old 3 m sales: dry run shows 100 → 94, apply takes it to 94 once, a second apply takes nothing", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
    for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
      await fail(
        api.post(
          "/admin/task-templates",
          { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
          admin
        )
      )
    }
    const sila = await login("SilaPast")
    await makeProducer(sila.id)
    const woven = await login("WovenPast")
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const warehouse = async (partnerId: string, name: string) => {
      const id = (
        await adminPost("/admin/stock-locations", { name: `${name} ${partnerId.slice(-6)}`, address: { address_1: `1 ${name} Road`, city: "Varanasi", country_code: "in" } })
      ).stock_location.id as string
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: id } }])
      return id
    }
    await warehouse(sila.id, "SilaPast")
    const wovenHome = await warehouse(woven.id, "WovenPast")
    const khadi = (await adminPost("/admin/inventory-items", { title: "Khadi", sku: `khadi-past-${Date.now().toString(36)}` })).inventory_item.id as string
    const inventory: any = container.resolve(Modules.INVENTORY)
    await inventory.createInventoryLevels([{ inventory_item_id: khadi, location_id: wovenHome, stocked_quantity: 100 }])
    const stocked = async () => {
      const [l] = await inventory.listInventoryLevels({ inventory_item_id: khadi, location_id: wovenHome })
      return Number(l?.stocked_quantity ?? 0)
    }
    const dispatches: any = container.resolve(FULLFILLED_ORDERS_MODULE)

    // Two ordinary 3 m sales, bought, paid and sent through the real routes.
    const orderIds: string[] = []
    for (let i = 0; i < 2; i++) {
      const bought = await api.post("/partners/purchases", { supplier_partner_id: woven.id, order_lines: [{ inventory_item_id: khadi, quantity: 3, price: 300 }] }, sila.headers)
      expect(bought.status).toBe(201)
      const orderId = bought.data.purchase.id as string
      const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, sila.headers)).data.bill
      await payBill(bill.id)
      const lineId = (await api.get(`/partners/inventory-orders/${orderId}`, woven.headers)).data.inventoryOrder.order_lines[0].id as string
      expect((await api.post(`/partners/inventory-orders/${orderId}/start`, {}, woven.headers)).status).toBe(200)
      expect((await api.post(`/partners/inventory-orders/${orderId}/complete`, { lines: [{ order_line_id: lineId, quantity: 3 }] }, woven.headers)).status).toBe(200)
      orderIds.push(orderId)
    }
    // Today's send takes the stock AND marks its dispatch (#3132 + this change).
    expect(await stocked()).toBe(94)
    const sent: any[] = await dispatches.listInventoryDispatches({ inventory_order_id: orderIds }, { take: null })
    expect(sent).toHaveLength(2)
    for (const d of sent) {
      expect(d.supplier_stock_taken_at).toBeTruthy()
      expect(d.supplier_stock_location_id).toBe(wovenHome)
    }

    // 🔧 Service writes: put both sends back as the pre-#3132 code left them —
    // stock never taken, no mark. No route can make an old send.
    await dispatches.updateInventoryDispatches(sent.map((d) => ({ id: d.id, supplier_stock_taken_at: null, supplier_stock_location_id: null })))
    await inventory.adjustInventory(khadi, wovenHome, 6)
    expect(await stocked()).toBe(100)

    const before = new Date(Date.now() + 60_000).toISOString()
    const run = async (dry_run: boolean, extra: Record<string, unknown> = {}) =>
      (await api.post(
        "/admin/ops/maintenance-jobs/correct-supplier-stock-for-past-sends/run",
        { dry_run, params: { before, partner_id: woven.id, ...extra } },
        admin
      )).data.result

    // `before` is required.
    const noBefore = await fail(
      api.post("/admin/ops/maintenance-jobs/correct-supplier-stock-for-past-sends/run", { dry_run: true, params: { partner_id: woven.id } }, admin)
    )
    expect(noBefore.status).toBe(400)

    // Dry run: says 100 → 94, changes nothing.
    const dry = await run(true)
    const row = dry.changes.find((c: any) => c.before === 100)
    expect(row).toMatchObject({ before: 100, after: 94 })
    expect(dry.applied).toBe(false)
    expect(await stocked()).toBe(100)

    // Apply: 94, both sends marked.
    const applied = await run(false)
    expect(applied.applied).toBe(true)
    expect(await stocked()).toBe(94)
    const marked: any[] = await dispatches.listInventoryDispatches({ inventory_order_id: orderIds }, { take: null })
    expect(marked.every((d) => !!d.supplier_stock_taken_at)).toBe(true)

    // A second apply takes nothing.
    const again = await run(false)
    expect(again.applied).toBe(false)
    expect(again.changes).toHaveLength(0)
    expect(await stocked()).toBe(94)
  })

  it("an item whose stock would go below 0 is flagged and left untouched", async () => {
    const container = getContainer()
    await ensureHouseStoreRegion(container)
    await createAdminUser(container)
    const admin = await getAuthHeaders(api)
    const adminPost = async (url: string, body: any) => (await api.post(url, body, admin)).data
    for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
      await fail(
        api.post(
          "/admin/task-templates",
          { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
          admin
        )
      )
    }
    const sila = await login("SilaNeg")
    await makeProducer(sila.id)
    const woven = await login("WovenNeg")
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const wovenHome = (
      await adminPost("/admin/stock-locations", { name: `WovenNeg ${woven.id.slice(-6)}`, address: { address_1: "1 Neg Road", city: "Varanasi", country_code: "in" } })
    ).stock_location.id as string
    await link.create([{ [PARTNER_MODULE]: { partner_id: woven.id }, [Modules.STOCK_LOCATION]: { stock_location_id: wovenHome } }])
    const silaHome = (
      await adminPost("/admin/stock-locations", { name: `SilaNeg ${sila.id.slice(-6)}`, address: { address_1: "2 Neg Road", city: "Varanasi", country_code: "in" } })
    ).stock_location.id as string
    await link.create([{ [PARTNER_MODULE]: { partner_id: sila.id }, [Modules.STOCK_LOCATION]: { stock_location_id: silaHome } }])
    const silk = (await adminPost("/admin/inventory-items", { title: "Silk", sku: `silk-neg-${Date.now().toString(36)}` })).inventory_item.id as string
    const inventory: any = container.resolve(Modules.INVENTORY)
    await inventory.createInventoryLevels([{ inventory_item_id: silk, location_id: wovenHome, stocked_quantity: 10 }])
    const bought = await api.post("/partners/purchases", { supplier_partner_id: woven.id, order_lines: [{ inventory_item_id: silk, quantity: 8, price: 300 }] }, sila.headers)
    expect(bought.status).toBe(201)
    const orderId = bought.data.purchase.id as string
    const bill = (await api.post("/partners/purchase-bills", { purchase_ids: [orderId], payment_mode: "full" }, sila.headers)).data.bill
    await payBill(bill.id)
    const lineId = (await api.get(`/partners/inventory-orders/${orderId}`, woven.headers)).data.inventoryOrder.order_lines[0].id as string
    expect((await api.post(`/partners/inventory-orders/${orderId}/start`, {}, woven.headers)).status).toBe(200)
    expect((await api.post(`/partners/inventory-orders/${orderId}/complete`, { lines: [{ order_line_id: lineId, quantity: 8 }] }, woven.headers)).status).toBe(200)
    const dispatches: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const sent: any[] = await dispatches.listInventoryDispatches({ inventory_order_id: orderId }, { take: null })
    // 🔧 Service writes: an old, untaken send, and stock counted down by hand to 5 since.
    await dispatches.updateInventoryDispatches(sent.map((d) => ({ id: d.id, supplier_stock_taken_at: null, supplier_stock_location_id: null })))
    const [lvl] = await inventory.listInventoryLevels({ inventory_item_id: silk, location_id: wovenHome })
    await inventory.adjustInventory(silk, wovenHome, 5 - Number(lvl.stocked_quantity))

    const res = (await api.post(
      "/admin/ops/maintenance-jobs/correct-supplier-stock-for-past-sends/run",
      { dry_run: false, params: { before: new Date(Date.now() + 60_000).toISOString(), partner_id: woven.id } },
      admin
    )).data.result
    expect(res.applied).toBe(false)
    expect(res.changes[0].note).toMatch(/FLAGGED/)
    const [after] = await inventory.listInventoryLevels({ inventory_item_id: silk, location_id: wovenHome })
    expect(Number(after.stocked_quantity)).toBe(5)
    const still: any[] = await dispatches.listInventoryDispatches({ inventory_order_id: orderId }, { take: null })
    expect(still.every((d) => !d.supplier_stock_taken_at)).toBe(true)
  })
})
