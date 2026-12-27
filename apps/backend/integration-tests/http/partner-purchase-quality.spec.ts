/**
 * #2732 S1c — our quality check decides when a supplier can bill a producer's purchase.
 *
 * What must hold:
 * - after payment and receipt, the supplier is offered NOTHING and a direct
 *   submit-payment is refused, until we record a check;
 * - passed → the whole order is billable, and no more;
 * - failed with a partial credit → the order less the credit;
 * - failed with replace → nothing;
 * - our own orders cannot be quality-checked (and are not gated);
 * - the producer sees the result on their purchase.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { processPayuLinkWebhook } from "../../src/api/store/payu/lib/process-link-webhook"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("producer purchase quality check (#2732 S1c)", () => {
    let adminHeaders: any
    let unique: number

    const post = async (url: string, body: any, cfg?: any) => {
      try {
        return await api.post(url, body, cfg)
      } catch (err: any) {
        throw new Error(`POST ${url} failed: ${err?.response?.status} ${JSON.stringify(err?.response?.data)}`)
      }
    }

    const makePartner = async (label: string) => {
      const email = `qc-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `Bill ${label} ${unique}`, handle: `qc-${label}-${unique}`, admin: { email, first_name: "B", last_name: "P" } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const l2 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      return { id: p.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    const makeLocation = async (name: string) =>
      (await post("/admin/stock-locations", { name: `${name} ${unique}` }, adminHeaders)).data.stock_location.id as string

    const linkWarehouse = async (partnerId: string, locationId: string) => {
      const link: any = getContainer().resolve(ContainerRegistrationKeys.LINK)
      await link.create([{ [PARTNER_MODULE]: { partner_id: partnerId }, [Modules.STOCK_LOCATION]: { stock_location_id: locationId } }])
    }

    const makeItem = async (title: string) =>
      (await post("/admin/inventory-items", { title, sku: `${title}-${unique}`.replace(/\s+/g, "-") }, adminHeaders)).data
        .inventory_item.id as string

    const makeProducer = async () => {
      const producer = await makePartner("producer")
      await linkWarehouse(producer.id, await makeLocation("Producer WH"))
      const plans: any = getContainer().resolve(PARTNER_PLAN_MODULE)
      for (const s of await plans.listPartnerSubscriptions({ partner_id: producer.id, status: "active" })) {
        await plans.updatePartnerSubscriptions({ id: s.id, status: "canceled" })
      }
      const plan = await plans.createPartnerPlans({
        name: `Growth ${unique}`,
        slug: `growth-${unique}-${Math.random().toString(36).slice(2, 7)}`,
        price: 2000,
        currency_code: "inr",
        features: { producer: true },
      })
      await plans.createPartnerSubscriptions({ partner_id: producer.id, plan_id: plan.id, status: "active", current_period_start: new Date() })
      return producer
    }

    /** An active supplier with a warehouse stocking one material. */
    const makeSupplier = async (label: string) => {
      const supplier = await makePartner(label)
      const partners: any = getContainer().resolve(PARTNER_MODULE)
      await partners.updatePartners({ id: supplier.id, status: "active" })
      const wh = await makeLocation(`${label} WH`)
      await linkWarehouse(supplier.id, wh)
      const item = await makeItem(`${label} cloth`)
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      await inv.createInventoryLevels([{ inventory_item_id: item, location_id: wh, stocked_quantity: 100 }])
      return { ...supplier, item }
    }

    const buy = async (producer: any, supplier: any, qty: number, price: number) =>
      (
        await post(
          "/partners/purchases",
          { supplier_partner_id: supplier.id, order_lines: [{ inventory_item_id: supplier.item, quantity: qty, price }] },
          producer.headers
        )
      ).data.purchase.id as string

    const supplierWorkList = async (supplier: any) => {
      const res = await api.get("/partners/inventory-orders", supplier.headers)
      expect(Array.isArray(res.data.inventory_orders)).toBe(true)
      return res.data.inventory_orders.map((o: any) => o.id) as string[]
    }

    const pendingPaymentId = async (billId: string) => {
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const rows = await svc.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
      expect(rows).toHaveLength(1)
      return rows[0].id as string
    }

    // PayU's own record of a genuine txn carries the udf1 it was paid against.
    const payuPaid = async (_txnid?: string, _min?: number, ref?: string) => ({ paid: true, status: "success", amount: null, raw: { udf1: ref } })
    const payuNotPaid = async () => ({ paid: false, status: "failure", amount: null, raw: {} })
    const webhook = (paymentId: string, verify: any) =>
      processPayuLinkWebhook(
        getContainer(),
        { status: "success", udf1: `pbill:${paymentId}`, txnid: `T-${paymentId}` },
        { verifyTransaction: verify }
      )

    beforeEach(async () => {
      unique = Date.now()
      await createAdminUser(getContainer())
      await ensureHouseStoreRegion(getContainer())
      adminHeaders = await getAuthHeaders(api)
      // send-to-partner opens these tasks for the supplier.
      for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
        await post(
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
          adminHeaders
        )
      }
    })

    /** Producer buys, pays in full through PayU (simulated), supplier ships, producer counts it in. */
    const boughtPaidReceived = async (qty: number, price: number) => {
      const producer = await makeProducer()
      const weaver = await makeSupplier("weaver")
      const id = await buy(producer, weaver, qty, price)
      const bill = (await post("/partners/purchase-bills", { purchase_ids: [id], payment_mode: "full" }, producer.headers)).data.bill
      await webhook(await pendingPaymentId(bill.id), payuPaid)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      await svc.updateInventoryOrders({ id, status: "Shipped" })
      const lineId = (await api.get(`/partners/purchases/${id}`, producer.headers)).data.purchase.lines[0].id
      await post(`/partners/incoming-deliveries/${id}/receive`, { lines: [{ order_line_id: lineId, quantity: qty }] }, producer.headers)
      return { producer, weaver, id }
    }

    const offered = async (supplier: any, orderId: string) => {
      const res = await api.get("/partners/payment-submissions/payable-inventory-orders", supplier.headers)
      expect(Array.isArray(res.data.payable_inventory_orders)).toBe(true)
      const row = res.data.payable_inventory_orders.find((r: any) => r.inventory_order_id === orderId)
      return row ? Number(row.amount) : 0
    }

    const submit = (supplier: any, orderId: string, amount: number) =>
      api
        .post(`/partners/inventory-orders/${orderId}/submit-payment`, { amount, payment_type: "Bank" }, supplier.headers)
        .catch((e: any) => e.response)

    const check = (orderId: string, body: any) =>
      api.post(`/admin/inventory-orders/${orderId}/quality-checks`, body, adminHeaders).catch((e: any) => e.response)

    it("received and paid, but unchecked: the supplier is offered nothing and cannot bill; a pass unlocks exactly the order", async () => {
      const { producer, weaver, id } = await boughtPaidReceived(12, 450) // 5,400

      expect(await offered(weaver, id)).toBe(0)
      const early = await submit(weaver, id, 100)
      expect(early.status).toBe(400)
      expect(JSON.stringify(early.data)).toMatch(/quality check/)

      const passed = await check(id, { result: "passed", notes: "Even weave, colour matches", photos: ["https://example.com/qc-1.jpg"] })
      expect(passed.status).toBe(201)
      expect(passed.data.quality_check.result).toBe("passed")

      expect(await offered(weaver, id)).toBe(5400)
      const ok = await submit(weaver, id, 5400)
      expect(ok.status).toBe(200)
      const over = await submit(weaver, id, 1)
      expect(over.status).toBe(400)

      const seen = (await api.get(`/partners/purchases/${id}`, producer.headers)).data.purchase.quality_check
      expect(seen).toMatchObject({ result: "passed", photos: ["https://example.com/qc-1.jpg"] })
    })

    it("a partial credit lowers what the supplier may bill; replace allows nothing", async () => {
      const { producer, weaver, id } = await boughtPaidReceived(10, 500) // 5,000
      const credit = await check(id, { result: "failed", outcome: "partial_credit", credit_amount: 600, notes: "Two metres off-shade" })
      expect(credit.status).toBe(201)
      expect(await offered(weaver, id)).toBe(4400)
      expect((await submit(weaver, id, 4401)).status).toBe(400)

      // A later check replaces the decision: failed and sent back.
      const back = await check(id, { result: "failed", outcome: "replace", notes: "Whole roll has holes" })
      expect(back.status).toBe(201)
      expect(await offered(weaver, id)).toBe(0)
      expect((await submit(weaver, id, 1)).status).toBe(400)

      // #2732 — the producer is told each decision, in their app, linked to the purchase.
      const feed = await getContainer()
        .resolve(Modules.NOTIFICATION)
        .listNotifications({ channel: "feed", receiver_id: producer.id }, { take: 50 })
      const forOrder = feed.filter((n: any) => n.resource_id === id && n.trigger_type === "producer_purchase_qc")
      expect(forOrder).toHaveLength(2)
      expect(forOrder.map((n: any) => n.data?.title).join(" | ")).toMatch(/600 off your bill/)
      expect(forOrder.map((n: any) => n.data?.description).join(" | ")).toMatch(/Whole roll has holes.*pay nothing more/)
      expect(forOrder.every((n: any) => n.data?.url === `/orders/purchases/${id}`)).toBe(true)
    })

    it("refuses checks that make no sense, and checks on our own orders", async () => {
      const { id } = await boughtPaidReceived(2, 100)
      expect((await check(id, { result: "failed", notes: "bad" })).status).toBe(400)
      expect((await check(id, { result: "failed", outcome: "partial_credit", credit_amount: 200, notes: "x" })).status).toBe(400)
      expect((await check(id, { result: "failed", outcome: "replace" })).status).toBe(400)

      // One of OUR orders (admin-made, no buyer partner): never quality-checked.
      const wh = await makeLocation("Our WH")
      const item = await makeItem("Our linen")
      const ours = (
        await post(
          "/admin/inventory-orders",
          {
            order_lines: [{ inventory_item_id: item, quantity: 1, price: 10 }],
            quantity: 1,
            total_price: 10,
            status: "Pending",
            expected_delivery_date: new Date().toISOString(),
            order_date: new Date().toISOString(),
            shipping_address: {},
            stock_location_id: wh,
          },
          adminHeaders
        )
      ).data.inventoryOrder
      const refused = await check(ours.id, { result: "passed" })
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/producer partner/)
    })
  })
})
