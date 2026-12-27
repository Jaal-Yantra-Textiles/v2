/**
 * #2732 S1b — a producer pays ONE bill for purchases from several suppliers.
 *
 * What must hold:
 * - a bill groups the producer's own Pending purchases; its total is the sum,
 *   in whole rupees; full asks for all of it, deposit for deposit_pct;
 * - nothing reaches a supplier until PayU confirms a payment — the webhook is
 *   re-verified, never trusted;
 * - once confirmed, EVERY purchase on the bill is sent to its own supplier;
 * - PayU's duplicate webhook records nothing twice and sends nothing twice;
 * - after a deposit, /pay asks for exactly the balance;
 * - nobody else can read or bill the producer's purchases.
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

  describe("partner purchase bills (#2732 S1b)", () => {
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
      const email = `bill-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `Bill ${label} ${unique}`, handle: `bill-${label}-${unique}`, admin: { email, first_name: "B", last_name: "P" } },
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

    it("one bill for two suppliers: nothing sent until PayU confirms, then both sent, and a duplicate webhook changes nothing", async () => {
      const producer = await makeProducer()
      const weaver = await makeSupplier("weaver")
      const dyer = await makeSupplier("dyer")
      const p1 = await buy(producer, weaver, 12, 450) // 5,400
      const p2 = await buy(producer, dyer, 3, 200.2) // 600.6

      const created = await post("/partners/purchase-bills", { purchase_ids: [p1, p2], payment_mode: "full" }, producer.headers)
      expect(created.status).toBe(201)
      const bill = created.data.bill
      expect(bill.total).toBe(6001) // 6,000.60 rounded once, to whole rupees
      expect(bill.due_now).toEqual({ kind: "full", amount: 6001 })
      expect(bill.status).toBe("awaiting_payment")
      expect(bill.orders.map((o: any) => o.id).sort()).toEqual([p1, p2].sort())

      // Asking again for the same purchases returns the same bill.
      const again = await post("/partners/purchase-bills", { purchase_ids: [p2, p1], payment_mode: "full" }, producer.headers)
      expect(again.data.bill.id).toBe(bill.id)

      expect((await api.get(`/partners/purchases/${p1}`, producer.headers)).data.purchase.sent_to_supplier).toBe(false)
      // Unpaid: neither supplier sees anything.
      expect(await supplierWorkList(weaver)).not.toContain(p1)
      expect(await supplierWorkList(dyer)).not.toContain(p2)

      // A webhook PayU does not confirm sends nothing.
      const payId = await pendingPaymentId(bill.id)
      const refused = await webhook(payId, payuNotPaid)
      expect(refused.completed).toBe(false)
      expect(await supplierWorkList(weaver)).not.toContain(p1)

      // Confirmed: paid, and each purchase goes to ITS supplier.
      const ok = await webhook(payId, payuPaid)
      expect(ok.completed).toBe(true)
      const paid = (await api.get(`/partners/purchase-bills/${bill.id}`, producer.headers)).data.bill
      expect(paid.status).toBe("paid")
      expect(paid.paid).toBe(6001)
      expect(paid.due_now).toBeNull()
      expect(await supplierWorkList(weaver)).toContain(p1)
      expect(await supplierWorkList(dyer)).toContain(p2)
      expect(await supplierWorkList(weaver)).not.toContain(p2)
      expect((await api.get(`/partners/purchases/${p1}`, producer.headers)).data.purchase.sent_to_supplier).toBe(true)

      // PayU's duplicate webhook: nothing recorded twice, nothing sent twice.
      const dup = await webhook(payId, payuPaid)
      expect(dup.completed).toBe(true)
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const paidRows = await svc.listPurchaseBillPayments({ bill_id: bill.id, status: "paid" })
      expect(paidRows).toHaveLength(1)
      const query: any = getContainer().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "inventory_orders", fields: ["id", "partner.id"], filters: { id: [p1, p2] } })
      for (const o of data) {
        const links = Array.isArray(o.partner) ? o.partner : [o.partner]
        expect(links.filter(Boolean)).toHaveLength(1)
      }

      // Paid bill: /pay refuses.
      const more = await api.post(`/partners/purchase-bills/${bill.id}/pay`, {}, producer.headers).catch((e: any) => e.response)
      expect(more.status).toBe(400)
    })

    it("deposit: 50% now sends the order; /pay then asks for exactly the balance", async () => {
      const producer = await makeProducer()
      const weaver = await makeSupplier("weaver")
      const p1 = await buy(producer, weaver, 10, 541) // 5,410

      const bill = (await post("/partners/purchase-bills", { purchase_ids: [p1], payment_mode: "deposit" }, producer.headers)).data.bill
      expect(bill.deposit_pct).toBe(50)
      expect(bill.due_now).toEqual({ kind: "deposit", amount: 2705 })

      await webhook(await pendingPaymentId(bill.id), payuPaid)
      const afterDeposit = (await api.get(`/partners/purchase-bills/${bill.id}`, producer.headers)).data.bill
      expect(afterDeposit.status).toBe("deposit_paid")
      expect(afterDeposit.paid).toBe(2705)
      expect(await supplierWorkList(weaver)).toContain(p1)

      const balance = (await post(`/partners/purchase-bills/${bill.id}/pay`, {}, producer.headers)).data.bill
      expect(balance.due_now).toEqual({ kind: "balance", amount: 2705 })
      await webhook(await pendingPaymentId(bill.id), payuPaid)
      const done = (await api.get(`/partners/purchase-bills/${bill.id}`, producer.headers)).data.bill
      expect(done.status).toBe("paid")
      expect(done.paid).toBe(5410)
    })

    it("nobody else can read the bill or put the producer's purchases on theirs", async () => {
      const producer = await makeProducer()
      const weaver = await makeSupplier("weaver")
      const p1 = await buy(producer, weaver, 1, 100)
      const bill = (await post("/partners/purchase-bills", { purchase_ids: [p1], payment_mode: "full" }, producer.headers)).data.bill

      const read = await api.get(`/partners/purchase-bills/${bill.id}`, weaver.headers).catch((e: any) => e.response)
      expect(read.status).toBe(404)
      const steal = await api
        .post("/partners/purchase-bills", { purchase_ids: [p1], payment_mode: "full" }, weaver.headers)
        .catch((e: any) => e.response)
      expect(steal.status).toBe(404)
      const pay = await api.post(`/partners/purchase-bills/${bill.id}/pay`, {}, weaver.headers).catch((e: any) => e.response)
      expect(pay.status).toBe(404)
    })
  })
})
