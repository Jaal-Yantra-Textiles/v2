/**
 * #2732 S1c-b — a producer's purchase that fails our quality check.
 *
 * What must hold:
 * - "replace" re-buys from ANOTHER supplier on the SAME bill with no new
 *   payment, sends it to that supplier, and credits back any saving;
 * - never dearer than the original, never the same supplier again, once only;
 * - after two replacements fail as well, the whole purchase comes off the bill
 *   and is due back to the producer, and no third replacement is allowed;
 * - a partial credit is due back; a later pass cancels it;
 * - "return to producer" gives up early; refunds are capped at what is due.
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

  describe("producer purchase replacement and money back (#2732 S1c-b)", () => {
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
      const email = `rp-${label}-${unique}@jyt.test`
      await post("/auth/partner/emailpass/register", { email, password: PASSWORD })
      const l1 = await post("/auth/partner/emailpass", { email, password: PASSWORD })
      const p = await post(
        "/partners",
        { name: `Bill ${label} ${unique}`, handle: `rp-${label}-${unique}`, admin: { email, first_name: "B", last_name: "P" } },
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


    const svc = () => getContainer().resolve(ORDER_INVENTORY_MODULE) as any

    const replace = (orderId: string, body: any) =>
      api.post(`/admin/inventory-orders/${orderId}/replacements`, body, adminHeaders).catch((e: any) => e.response)

    const bill = async (billId: string) => (await api.get(`/admin/purchase-bills/${billId}`, adminHeaders)).data.bill

    const billIdOf = async (orderId: string) => (await svc().retrieveInventoryOrder(orderId, { relations: ["bill"] })).bill.id as string

    /** The supplier ships, the producer counts every line in. */
    const shipAndReceive = async (producer: any, orderId: string) => {
      await svc().updateInventoryOrders({ id: orderId, status: "Shipped" })
      const lines = (await api.get(`/partners/purchases/${orderId}`, producer.headers)).data.purchase.lines
      await post(
        `/partners/incoming-deliveries/${orderId}/receive`,
        { lines: lines.map((l: any) => ({ order_line_id: l.id, quantity: l.quantity })) },
        producer.headers
      )
    }

    const failReplace = (id: string) => check(id, { result: "failed", outcome: "replace", notes: "Uneven weave" })

    it("replace: another supplier, same bill, no new payment; the saving comes back; no repeats", async () => {
      const { producer, weaver, id } = await boughtPaidReceived(12, 450) // 5,400 paid
      const billId = await billIdOf(id)
      expect((await failReplace(id)).status).toBe(201)

      const second = await makeSupplier("weaver2")
      const line = (price: number) => ({ supplier_partner_id: second.id, order_lines: [{ inventory_item_id: second.item, quantity: 12, price }] })

      const dearer = await replace(id, line(460))
      expect(dearer.status).toBe(400)
      expect(JSON.stringify(dearer.data)).toMatch(/more than the 5400/)

      const same = await replace(id, { supplier_partner_id: weaver.id, order_lines: [{ inventory_item_id: weaver.item, quantity: 12, price: 400 }] })
      expect(same.status).toBe(400)
      expect(JSON.stringify(same.data)).toMatch(/Choose another supplier/)

      const ok = await replace(id, line(400)) // 4,800
      expect(ok.status).toBe(201)
      const r = ok.data.replacement
      expect(r).toMatchObject({ replaces_order_id: id, try_number: 1, bill_id: billId, sent_to_supplier: true })

      // On the same bill, with the supplier — and no new payment asked.
      expect(await supplierWorkList(second)).toContain(r.replacement_id)
      const b = await bill(billId)
      expect(b.orders.map((o: any) => o.id).sort()).toEqual([id, r.replacement_id].sort())
      expect(b.due_now).toBeNull()
      expect(b).toMatchObject({ paid: 5400, credits: 600, owed_total: 4800, refund_due: 600 })
      expect(await svc().listPurchaseBillPayments({ bill_id: billId })).toHaveLength(1)

      // The producer sees both directions.
      const orig = (await api.get(`/partners/purchases/${id}`, producer.headers)).data.purchase
      expect(orig.replaced_by).toEqual({ id: r.replacement_id })
      const repl = (await api.get(`/partners/purchases/${r.replacement_id}`, producer.headers)).data.purchase
      expect(repl.replaces_order_id).toBe(id)

      // Once only, and the decision behind it is locked.
      const again = await replace(id, line(400))
      expect(again.status).toBe(400)
      expect(JSON.stringify(again.data)).toMatch(/already replaced/)
      const recheck = await check(id, { result: "passed" })
      expect(recheck.status).toBe(400)
      expect(JSON.stringify(recheck.data)).toMatch(/already replaced/)

      // Neither supplier can bill yet: the first failed, the second is unchecked.
      expect(await offered(weaver, id)).toBe(0)
      expect(await offered(second, r.replacement_id)).toBe(0)

      // A refund is capped at what is due back.
      const tooMuch = await api
        .post(`/admin/purchase-bills/${billId}/refunds`, { amount: 601, method: "upi", reference: "UTR1" }, adminHeaders)
        .catch((e: any) => e.response)
      expect(tooMuch.status).toBe(400)
      const refunded = await post(`/admin/purchase-bills/${billId}/refunds`, { amount: 600, method: "upi", reference: "UTR1" }, adminHeaders)
      expect(refunded.data.bill).toMatchObject({ refunded: 600, refund_due: 0, status: "paid" })
    })

    // #2732 — what the producer was told, in their app.
    const producerFeed = async (producerId: string, trigger: string) =>
      (
        await getContainer()
          .resolve(Modules.NOTIFICATION)
          .listNotifications({ channel: "feed", receiver_id: producerId }, { take: 100 })
      ).filter((n: any) => n.trigger_type === trigger)

    it("after two failed replacements the whole purchase comes back to the producer, and there is no third", async () => {
      const { producer, id } = await boughtPaidReceived(10, 500) // 5,000 paid
      const billId = await billIdOf(id)
      await failReplace(id)

      const w2 = await makeSupplier("weaver2")
      const r1 = (await replace(id, { supplier_partner_id: w2.id, order_lines: [{ inventory_item_id: w2.item, quantity: 10, price: 500 }] })).data
        .replacement.replacement_id
      await shipAndReceive(producer, r1)
      expect((await failReplace(r1)).status).toBe(201)
      expect((await bill(billId)).refund_due).toBe(0) // still trying

      const w3 = await makeSupplier("weaver3")
      const second = await replace(r1, { supplier_partner_id: w3.id, order_lines: [{ inventory_item_id: w3.item, quantity: 10, price: 500 }] })
      expect(second.status).toBe(201)
      expect(second.data.replacement.try_number).toBe(2)
      const r2 = second.data.replacement.replacement_id
      await shipAndReceive(producer, r2)
      expect((await failReplace(r2)).status).toBe(201)

      const b = await bill(billId)
      expect(b).toMatchObject({ paid: 5000, credits: 5000, owed_total: 0, refund_due: 5000 })
      expect(b.adjustments.map((a: any) => a.reason)).toEqual(["replacements_exhausted"])

      const w4 = await makeSupplier("weaver4")
      const third = await replace(r2, { supplier_partner_id: w4.id, order_lines: [{ inventory_item_id: w4.item, quantity: 10, price: 500 }] })
      expect(third.status).toBe(400)
      expect(JSON.stringify(third.data)).toMatch(/money goes back/)

      // Told about each replacement (named supplier, try n of 2), linked to the new purchase,
      const replaced = await producerFeed(producer.id, "producer_purchase_replacement")
      expect(replaced.map((n: any) => n.resource_id).sort()).toEqual([r1, r2].sort())
      expect(replaced.map((n: any) => n.data?.description).join(" | ")).toMatch(/try 2 of 2/)
      // and that the money comes back after the third failure: once, the full amount.
      const back = await producerFeed(producer.id, "producer_purchase_money_back")
      expect(back).toHaveLength(1)
      expect(back[0].data?.title).toMatch(/5,000 is coming back to you/)
    })

    it("partial credit is due back; a later pass cancels it", async () => {
      const { id } = await boughtPaidReceived(10, 500)
      const billId = await billIdOf(id)
      expect((await check(id, { result: "failed", outcome: "partial_credit", credit_amount: 700, notes: "Two metres stained" })).status).toBe(201)
      expect(await bill(billId)).toMatchObject({ credits: 700, refund_due: 700 })

      expect((await check(id, { result: "passed", notes: "Stain washed out" })).status).toBe(201)
      expect(await bill(billId)).toMatchObject({ credits: 0, refund_due: 0 })
    })

    it("return to producer: gives up without a replacement; then no replacement is allowed", async () => {
      const { producer, id } = await boughtPaidReceived(10, 500)
      const billId = await billIdOf(id)
      await failReplace(id)
      const back = await post(`/admin/inventory-orders/${id}/return-to-producer`, { notes: "No other weaver has this yarn" }, adminHeaders)
      expect(back.data.bill).toMatchObject({ credits: 5000, refund_due: 5000 })

      const w2 = await makeSupplier("weaver2")
      const late = await replace(id, { supplier_partner_id: w2.id, order_lines: [{ inventory_item_id: w2.item, quantity: 10, price: 500 }] })
      expect(late.status).toBe(400)
      expect(JSON.stringify(late.data)).toMatch(/already returned/)

      const told = await producerFeed(producer.id, "producer_purchase_money_back")
      expect(told).toHaveLength(1)
      expect(told[0].resource_id).toBe(id)
      expect(told[0].data?.description).toMatch(/No other weaver has this yarn.*5,000 will be returned/)
    })

    // Found by the local end-to-end run of the admin screen on 2026-12-03.
    it("a refunded replacement saving never locks the replacement's check; an unpaid or part-paid bill buys no replacement", async () => {
      const { producer, id } = await boughtPaidReceived(12, 450) // 5,400 paid
      const billId = await billIdOf(id)
      await failReplace(id)
      const second = await makeSupplier("weaver2")
      const r = (
        await post(
          `/admin/inventory-orders/${id}/replacements`,
          { supplier_partner_id: second.id, order_lines: [{ inventory_item_id: second.item, quantity: 12, price: 400 }] },
          adminHeaders
        )
      ).data.replacement.replacement_id
      // The 600 saving is sent back BEFORE the replacement arrives and is checked.
      await post(`/admin/purchase-bills/${billId}/refunds`, { amount: 600, method: "upi", reference: "UTR9" }, adminHeaders)
      await shipAndReceive(producer, r)

      const view = (await api.get(`/admin/inventory-orders/${r}/producer-purchase`, adminHeaders)).data.purchase
      expect(view).toMatchObject({ is_producer_purchase: true, try_number: 1, budget: 4800 })
      expect(view.actions.record_check).toEqual({ allowed: true, reason: null })
      expect((await check(r, { result: "passed" })).status).toBe(201)
      expect(await offered(second, r)).toBe(4800)

      // Unpaid: the purchase never went to the supplier, so there is nothing to check.
      unique += 1 // a second producer in one test needs its own email
      const p2 = await makeProducer()
      const w = await makeSupplier("weaver3")
      const unpaid = await buy(p2, w, 5, 100)
      await post("/partners/purchase-bills", { purchase_ids: [unpaid], payment_mode: "full" }, p2.headers)
      const early = await check(unpaid, { result: "failed", outcome: "replace", notes: "probe" })
      expect(early.status).toBe(400)
      expect(JSON.stringify(early.data)).toMatch(/not gone to the supplier/)
      const unpaidView = (await api.get(`/admin/inventory-orders/${unpaid}/producer-purchase`, adminHeaders)).data.purchase
      expect(unpaidView.actions.record_check.allowed).toBe(false)

      // Deposit paid: the order went out and can be checked, but only part of the money
      // is in — a replacement would spend money nobody paid. Money back stays open.
      unique += 1
      const p3 = await makeProducer()
      const w4 = await makeSupplier("weaver4")
      const part = await buy(p3, w4, 10, 100)
      const dBill = (await post("/partners/purchase-bills", { purchase_ids: [part], payment_mode: "deposit" }, p3.headers)).data.bill
      await webhook(await pendingPaymentId(dBill.id), payuPaid)
      await shipAndReceive(p3, part)
      expect((await failReplace(part)).status).toBe(201)
      const partView = (await api.get(`/admin/inventory-orders/${part}/producer-purchase`, adminHeaders)).data.purchase
      expect(partView.actions.replace.allowed).toBe(false)
      expect(partView.actions.return_money.allowed).toBe(true)
      const w5 = await makeSupplier("weaver5")
      const refused = await replace(part, { supplier_partner_id: w5.id, order_lines: [{ inventory_item_id: w5.item, quantity: 10, price: 100 }] })
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/not paid this bill in full/)
      expect(await supplierWorkList(w5)).toEqual([])
    })

    it("failed goods leave the producer's stock on 'replace', come back if the decision changes, and never leave twice", async () => {
      const { weaver, id } = await boughtPaidReceived(6, 100)
      const inv: any = getContainer().resolve(Modules.INVENTORY)
      // The weaver's own shelf holds 100; the other level is the producer's warehouse.
      const producerShelf = async () => {
        const levels = await inv.listInventoryLevels({ inventory_item_id: weaver.item })
        const mine = levels.filter((l: any) => Number(l.stocked_quantity) !== 100)
        expect(mine).toHaveLength(1)
        return Number(mine[0].stocked_quantity)
      }
      expect(await producerShelf()).toBe(6) // counted in on receipt

      expect((await failReplace(id)).status).toBe(201)
      expect(await producerShelf()).toBe(0)
      expect((await failReplace(id)).status).toBe(201) // same decision again
      expect(await producerShelf()).toBe(0)

      const view = (await api.get(`/admin/inventory-orders/${id}/producer-purchase`, adminHeaders)).data.purchase
      expect(view.goods_out.removed).toEqual([{ inventory_item_id: weaver.item, quantity: 6 }])

      // Kept after all, with a credit: the goods go back on the shelf.
      expect((await check(id, { result: "failed", outcome: "partial_credit", credit_amount: 100, notes: "Kept, one metre short" })).status).toBe(201)
      expect(await producerShelf()).toBe(6)
      expect((await api.get(`/admin/inventory-orders/${id}/producer-purchase`, adminHeaders)).data.purchase.goods_out).toBeNull()
    })
  })
})
