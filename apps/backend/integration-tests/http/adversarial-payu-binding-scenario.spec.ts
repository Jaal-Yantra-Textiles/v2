/**
 * ADVERSARIAL round 2 — PayU binding (#3108), through the real public webhook.
 *
 * Only PayU's verify_payment is stubbed (a table of txns as PayU records them).
 * Each test asserts what SHOULD happen; a bug would be an it.todo naming the
 * file:line with its repro kept as it.skip.
 *
 * Run:
 *   pnpm test:integration:http:shared --runTestsByPath ./integration-tests/http/adversarial-payu-binding-scenario.spec.ts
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

  describe("adversarial: a PayU payment counts only for the record PayU says it was for", () => {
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


    /** A 10-piece ₹1,000 purchase on a deposit bill: ₹5,000 now, ₹5,000 later. */
    const depositBill = async () => {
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
      return { producer, bill, deposit: await pendingPayment(bill.id) }
    }
    const billOf = async (producer: any, billId: string) => (await api.get(`/partners/purchase-bills/${billId}`, producer.headers)).data.bill

    it("PayU's record must name THIS payment exactly: another record type, another case, or no udf1 at all pays nothing", async () => {
      const { producer, bill, deposit } = await depositBill()
      const tries: Array<[string, string]> = [
        [`ptbill:${deposit.id}`, "another record type, same id"],
        [`balance:${deposit.id}`, "a balance link, same id"],
        [`PBILL:${deposit.id}`, "upper case"],
        [`pbill:${deposit.id.toLowerCase()}`, "lower-cased id"],
        [`pbill:${deposit.id}x`, "id with a tail"],
        ["", "no udf1"],
      ]
      for (const [udf1, label] of tries) {
        const txn = `T-${label.replace(/\W+/g, "-")}-${unique}`
        payuTxns[txn] = { status: "success", amount: 5000, udf1 }
        const out = await webhook(deposit.id, txn)
        expect([label, out.completed]).toEqual([label, false])
      }
      const after = await billOf(producer, bill.id)
      expect([after.status, after.paid]).toEqual([bill.status, 0])
      // Then the genuine one pays it — PayU's own record padded with spaces still names it.
      payuTxns[`T-ok-${unique}`] = { status: "success", amount: 5000, udf1: ` pbill:${deposit.id} ` }
      expect(await webhook(deposit.id, `T-ok-${unique}`)).toMatchObject({ completed: true })
      expect((await billOf(producer, bill.id)).paid).toBe(5000)
    })

    it("a txn that paid one producer's bill never pays another producer's bill", async () => {
      const one = await depositBill()
      unique = Date.now() + 1
      const two = await depositBill()
      payuTxns[`T-one-${unique}`] = { status: "success", amount: 5000, udf1: `pbill:${one.deposit.id}` }
      expect(await webhook(one.deposit.id, `T-one-${unique}`)).toMatchObject({ completed: true })
      // The same txn named against the other bill: PayU's record is for bill one.
      expect(await webhook(two.deposit.id, `T-one-${unique}`)).toMatchObject({ completed: false })
      expect((await billOf(two.producer, two.bill.id)).paid).toBe(0)
    })

    it("a link cancelled by staff and paid late is recorded once, and a fresh link afterwards never takes the bill past its total", async () => {
      const { producer, bill, deposit } = await depositBill()
      const cancel = await post(`/admin/purchase-bills/${bill.id}/cancel-link`, { reason: "wrong amount" }, adminHeaders)
      expect(cancel.status).toBe(200)
      // The producer asks for a fresh link.
      await post(`/partners/purchase-bills/${bill.id}/pay`, {}, producer.headers)
      const fresh = await pendingPayment(bill.id)
      expect(fresh.id).not.toBe(deposit.id)

      // The old (cancelled) link is paid late: real money, recorded.
      payuTxns[`T-late-${unique}`] = { status: "success", amount: 5000, udf1: `pbill:${deposit.id}` }
      await webhook(deposit.id, `T-late-${unique}`)
      await webhook(deposit.id, `T-late-${unique}`)
      const afterLate = await billOf(producer, bill.id)
      // Then the fresh link is paid too.
      const svc: any = getContainer().resolve(ORDER_INVENTORY_MODULE)
      const freshRow = await svc.retrievePurchaseBillPayment(fresh.id)
      payuTxns[`T-fresh-${unique}`] = { status: "success", amount: Number(freshRow.amount), udf1: `pbill:${fresh.id}` }
      await webhook(fresh.id, `T-fresh-${unique}`)
      const end = await billOf(producer, bill.id)
      // eslint-disable-next-line no-console
      console.log(
        `[adversarial] late on cancelled: paid ${afterLate.paid} (${afterLate.status}); fresh link asked ${freshRow.amount} (status ${freshRow.status}); end paid ${end.paid} (${end.status}) refund_due ${JSON.stringify(end.refund_due ?? null)}`
      )
      expect(afterLate.paid).toBe(5000)
      // Never more than the ₹10,000 bill counted as paid toward it, unless the excess shows as owed back.
      expect(end.paid <= 10000 || Number(end.refund_due ?? 0) > 0).toBe(true)
    })
  })
})
