/**
 * 🔴 A PayU payment counts only for the bill payment it was made for.
 *
 * Driven through the REAL public webhook (`POST /webhooks/payu/link`) with
 * nothing injected: the route re-queries PayU's `verify_payment`, which is the
 * only thing stubbed here (a table of transactions as PayU records them).
 *
 * What must hold:
 * - a genuine deposit txn pays the deposit;
 * - that SAME txn named against the balance payment pays nothing;
 * - a store order's txn named against the balance pays nothing;
 * - each refusal tells admin;
 * - the genuine balance txn then pays the bill, once.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { ensureHouseStoreRegion } from "../helpers/ensure-house-store-region"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180000)

const PASSWORD = "supersecret"

/** Transactions as PayU itself records them (what verify_payment answers). */
const payuTxns: Record<string, { status: string; amount: number; udf1: string }> = {}

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()

  describe("PayU txn replay onto another bill payment (purchase bills)", () => {
    const realFetch = global.fetch
    const savedEnv = { key: process.env.PAYU_MERCHANT_KEY, salt: process.env.PAYU_MERCHANT_SALT }
    let adminHeaders: any
    let unique: number

    beforeAll(() => {
      process.env.PAYU_MERCHANT_KEY = "test_key"
      process.env.PAYU_MERCHANT_SALT = "test_salt"
      global.fetch = (async (url: any, init?: any) => {
        if (String(url).includes("postservice.php")) {
          const txnid = new URLSearchParams(String(init?.body ?? "")).get("var1") ?? ""
          const t = payuTxns[txnid]
          return {
            json: async () =>
              t
                ? {
                    status: 1,
                    transaction_details: {
                      [txnid]: { txnid, status: t.status, transaction_amount: String(t.amount), udf1: t.udf1, mihpayid: `mih_${txnid}` },
                    },
                  }
                : { status: 0, transaction_details: {} },
          } as any
        }
        return realFetch(url, init)
      }) as any
    })

    afterAll(() => {
      global.fetch = realFetch
      process.env.PAYU_MERCHANT_KEY = savedEnv.key
      process.env.PAYU_MERCHANT_SALT = savedEnv.salt
    })

    const post = async (url: string, body: any, cfg?: any) => {
      try {
        return await api.post(url, body, cfg)
      } catch (err: any) {
        throw new Error(`POST ${url} failed: ${err?.response?.status} ${JSON.stringify(err?.response?.data)}`)
      }
    }

    const makePartner = async (label: string) => {
      const email = `replay-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `Replay ${label} ${unique}`, handle: `replay-${label}-${unique}`, admin: { email, first_name: "R", last_name: "P" } },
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

    const makeSupplier = async () => {
      const supplier = await makePartner("weaver")
      const partners: any = getContainer().resolve(PARTNER_MODULE)
      await partners.updatePartners({ id: supplier.id, status: "active" })
      const wh = await makeLocation("Weaver WH")
      await linkWarehouse(supplier.id, wh)
      const item = (await post("/admin/inventory-items", { title: "cloth", sku: `cloth-${unique}` }, adminHeaders)).data.inventory_item.id
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      await inv.createInventoryLevels([{ inventory_item_id: item, location_id: wh, stocked_quantity: 100 }])
      return { ...supplier, item }
    }

    const pendingPayment = async (billId: string) => {
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const rows = await svc.listPurchaseBillPayments({ bill_id: billId, status: "pending" })
      expect(rows).toHaveLength(1)
      return rows[0] as { id: string; kind: string }
    }

    /** The public webhook, exactly as PayU (or anyone) can call it. */
    const webhook = async (paymentId: string, txnid: string) =>
      (await api.post("/webhooks/payu/link", { status: "success", udf1: `pbill:${paymentId}`, txnid })).data

    const adminAlerts = async (title: string) => {
      const notifications: any = getContainer().resolve(Modules.NOTIFICATION)
      const rows = await notifications.listNotifications({ channel: "feed" }, { take: 500 })
      return rows.filter((n: any) => n?.data?.title === title)
    }

    beforeEach(async () => {
      unique = Date.now()
      await createAdminUser(getContainer())
      await ensureHouseStoreRegion(getContainer())
      adminHeaders = await getAuthHeaders(api)
      for (const name of ["partner-order-sent", "partner-order-received", "partner-order-shipped"]) {
        await post(
          "/admin/task-templates",
          { name, description: `${name} template`, priority: "medium", estimated_duration: 30, eventable: true, notifiable: true, metadata: { workflow_type: "partner_assignment" } },
          adminHeaders
        )
      }
    })

    it("a deposit's txn, or a store order's txn, never pays the balance; the balance's own txn does, once", async () => {
      const producer = await makeProducer()
      const weaver = await makeSupplier()
      const purchase = (
        await post(
          "/partners/purchases",
          { supplier_partner_id: weaver.id, order_lines: [{ inventory_item_id: weaver.item, quantity: 10, price: 1000 }] },
          producer.headers
        )
      ).data.purchase.id as string

      const bill = (await post("/partners/purchase-bills", { purchase_ids: [purchase], payment_mode: "deposit" }, producer.headers)).data.bill
      expect(bill.due_now).toEqual({ kind: "deposit", amount: 5000 })

      // The genuine deposit: PayU records it against the deposit payment.
      const deposit = await pendingPayment(bill.id)
      payuTxns[`T1-${unique}`] = { status: "success", amount: 5000, udf1: `pbill:${deposit.id}` }
      expect(await webhook(deposit.id, `T1-${unique}`)).toMatchObject({ completed: true })
      const afterDeposit = (await api.get(`/partners/purchase-bills/${bill.id}`, producer.headers)).data.bill
      expect(afterDeposit.status).toBe("deposit_paid")
      expect(afterDeposit.paid).toBe(5000)

      // The balance is asked for.
      await post(`/partners/purchase-bills/${bill.id}/pay`, {}, producer.headers)
      const balance = await pendingPayment(bill.id)
      expect(balance.kind).toBe("balance")

      // 🔴 Replaying the deposit's txn against the balance pays nothing.
      const alertsBefore = (await adminAlerts("PayU payment refused: paid for something else")).length
      expect(await webhook(balance.id, `T1-${unique}`)).toMatchObject({ completed: false, reason: "not_verified" })

      // 🔴 A store order's real txn (paid for a cart, enough to cover it) pays nothing either.
      payuTxns[`T-cart-${unique}`] = { status: "success", amount: 99999, udf1: "cart_01REALORDER" }
      expect(await webhook(balance.id, `T-cart-${unique}`)).toMatchObject({ completed: false })

      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      expect((await svc.retrievePurchaseBillPayment(balance.id)).status).toBe("pending")
      const stillHalf = (await api.get(`/partners/purchase-bills/${bill.id}`, producer.headers)).data.bill
      expect(stillHalf.status).toBe("deposit_paid")
      expect(stillHalf.paid).toBe(5000)
      expect((await adminAlerts("PayU payment refused: paid for something else")).length).toBe(alertsBefore + 2)

      // The balance's own txn pays it.
      payuTxns[`T2-${unique}`] = { status: "success", amount: 5000, udf1: `pbill:${balance.id}` }
      expect(await webhook(balance.id, `T2-${unique}`)).toMatchObject({ completed: true })
      const paid = (await api.get(`/partners/purchase-bills/${bill.id}`, producer.headers)).data.bill
      expect(paid.status).toBe("paid")
      expect(paid.paid).toBe(10000)
      const row = await svc.retrievePurchaseBillPayment(balance.id)
      expect(row).toMatchObject({ status: "paid", payu_txnid: `T2-${unique}` })

      // PayU's duplicate webhook records nothing twice.
      await webhook(balance.id, `T2-${unique}`)
      const again = (await api.get(`/partners/purchase-bills/${bill.id}`, producer.headers)).data.bill
      expect(again.paid).toBe(10000)
    })
  })
})
