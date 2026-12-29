/**
 * What the portal's money screens read: how much a supplier may ask for now,
 * the partner's own credits, and their own fees, newest first.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../src/modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_BILLING_MODULE } from "../../src/modules/partner_billing"
import { createPaymentAndLinkWorkflow } from "../../src/workflows/internal_payments/create-payment-and-link"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { producerMakerWorld } from "../helpers/producer-maker-world"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  const world = producerMakerWorld(api, getContainer)
  const settle = (p: Promise<any>) => p.catch((e: any) => e.response)
  let n = 0

  /** 1,000 of cloth: 10 at 100. */
  const seedOrder = async (partnerId: string, admin: any, extra: any = {}) => {
    const tag = `${Date.now()}-${++n}`
    const item = (await api.post("/admin/inventory-items", { sku: `cotton-${tag}`, title: "Cotton" }, admin)).data.inventory_item.id
    const loc = (await api.post("/admin/stock-locations", { name: `W ${tag}` }, admin)).data.stock_location.id
    const res = await api.post(
      "/admin/inventory-orders",
      {
        order_lines: [{ inventory_item_id: item, quantity: 10, price: 100 }],
        quantity: 10,
        total_price: 1000,
        status: "Pending",
        expected_delivery_date: new Date().toISOString(),
        order_date: new Date().toISOString(),
        shipping_address: {},
        stock_location_id: loc,
        ...extra,
      },
      admin
    )
    const id = res.data.inventoryOrder.id as string
    await api.post(`/admin/inventory-orders/${id}/assign-partner`, { partner_id: partnerId }, admin)
    const read = await api.get(`/admin/inventory-orders/${id}?fields=id,orderlines.id`, admin)
    return { id, line: read.data.inventoryOrder.orderlines[0].id as string }
  }
  const receive = async (o: { id: string; line: string }, quantity_delta: number) => {
    const c = getContainer()
    const row = await (c.resolve(FULLFILLED_ORDERS_MODULE) as any).createLine_fulfillments({
      quantity_delta,
      event_type: quantity_delta < 0 ? "correction" : "received",
      transaction_id: `money-${++n}`,
      metadata: {},
    })
    const receipt = { [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: row.id } }
    await (c.resolve(ContainerRegistrationKeys.LINK) as any).create([
      { [ORDER_INVENTORY_MODULE]: { inventory_order_line_id: o.line }, ...receipt },
      { [ORDER_INVENTORY_MODULE]: { inventory_orders_id: o.id }, ...receipt },
    ])
  }

  it("the order says how much may be asked for, and submit takes exactly that", async () => {
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    const supplier = await world.login("supplier")
    const other = await world.login("other")
    const o = await seedOrder(supplier.id, admin)
    const read = async () =>
      (await api.get(`/partners/inventory-orders/${o.id}`, supplier.headers)).data.inventoryOrder.ask_payment
    const ask = (amount: number) =>
      settle(api.post(`/partners/inventory-orders/${o.id}/submit-payment`, { amount, payment_type: "Bank" }, supplier.headers))

    expect(await read()).toEqual({ allowed_now: 0, used: 0, reason: "awaiting_receipt" })
    expect((await ask(1)).status).toBe(400)

    await receive(o, 4)
    expect(await read()).toEqual({ allowed_now: 400, used: 0, reason: null })
    expect((await ask(400.01)).status).toBe(400)
    expect((await ask(150)).status).toBeLessThan(300)
    expect(await read()).toEqual({ allowed_now: 250, used: 150, reason: null })
    expect((await ask(250)).status).toBeLessThan(300)
    expect(await read()).toEqual({ allowed_now: 0, used: 400, reason: "all_asked" })

    // A count corrected down after the money was asked for never shows less than nothing.
    await receive(o, -1)
    expect(await read()).toMatchObject({ allowed_now: 0, reason: "all_asked" })
    await receive(o, 7)
    expect(await read()).toEqual({ allowed_now: 600, used: 400, reason: null })

    // Claimed through a payout: the same goods are gone from here too.
    const bill = await settle(
      api.post("/partners/payment-submissions", { inventory_order_lines: [{ inventory_order_id: o.id, amount: 600 }] }, supplier.headers)
    )
    expect(bill.status).toBe(201)
    expect(await read()).toEqual({ allowed_now: 0, used: 1000, reason: "settled" })

    expect((await settle(api.get(`/partners/inventory-orders/${o.id}`, other.headers))).status).toBeGreaterThanOrEqual(400)
  })

  it("an agreed advance can be asked for before anything arrives", async () => {
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    const supplier = await world.login("supplier")
    const o = await seedOrder(supplier.id, admin)
    await (getContainer().resolve(ORDER_INVENTORY_MODULE) as any).updateInventoryOrders({
      id: o.id, payment_terms: "advance", advance_percent: 30,
    })
    const res = await api.get(`/partners/inventory-orders/${o.id}`, supplier.headers)
    expect(res.data.inventoryOrder.ask_payment).toEqual({ allowed_now: 300, used: 0, reason: null })
  })

  it("every money figure names its own currency for an order, credit, fee or payment outside India", async () => {
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    const me = await world.login("overseas")
    const aud = await seedOrder(me.id, admin, { currency_code: "aud" })
    const inr = await seedOrder(me.id, admin)
    await receive(aud, 10)
    const own = async (id: string) => (await api.get(`/partners/inventory-orders/${id}`, me.headers)).data.inventoryOrder
    expect(await own(aud.id)).toMatchObject({ currency_code: "aud", ask_payment: { allowed_now: 1000 } })
    expect((await own(inr.id)).currency_code).toBe("inr")

    // A payment row has no currency: it takes its payout's, else its order's, else none.
    const pay = async (extra: any) =>
      (
        await createPaymentAndLinkWorkflow(getContainer()).run({
          input: {
            payment: { amount: 100, status: "Completed", payment_type: "Bank", payment_date: new Date() } as any,
            partnerIds: [me.id],
            ...extra,
          },
        })
      ).result.payment.id as string
    const forOrder = await pay({ inventoryOrderIds: [aud.id] })
    const forNothing = await pay({})
    const submissions: any = getContainer().resolve("payment_submissions")
    const claim = async (currency: string) => {
      const res = await api.post(
        "/partners/payment-submissions",
        { inventory_order_lines: [{ inventory_order_id: aud.id, amount: 200 }] },
        me.headers
      )
      const id = res.data.payment_submission.id as string
      await submissions.updatePaymentSubmissions({ id, currency })
      return id
    }
    const usd = await claim("usd")
    const forPayout = await pay({ inventoryOrderIds: [aud.id], paymentSubmissionIds: [usd] })
    const forBoth = await pay({ paymentSubmissionIds: [usd, await claim("aud")] })
    const listed = (await api.get(`/partners/${me.id}/payments`, me.headers)).data.payments
    expect(Object.fromEntries(listed.map((p: any) => [p.id, p.currency_code]))).toEqual({
      [forOrder]: "aud", [forNothing]: null, [forBoth]: null, [forPayout]: "usd",
    })

    await api.post(`/admin/partners/${me.id}/credits`, { amount: 50, reason: "Paid early", currency_code: "aud" }, admin)
    expect((await api.get("/partners/credits", me.headers)).data.credits[0].currency_code).toBe("aud")
    await (getContainer().resolve(PARTNER_BILLING_MODULE) as any).createPartnerFees({
      partner_id: me.id, order_id: "order_aud", order_total: 1000, currency_code: "aud", fee_basis: "percentage", fee_rate: 200,
      fee_amount: 20, status: "accrued", accrued_at: new Date(),
    })
    const fees = (await api.get(`/partners/${me.id}/fees?limit=5`, me.headers)).data
    expect(fees.fees[0].currency_code).toBe("aud")
    expect(Object.keys(fees.summary.by_currency)).toEqual(["aud"])
  })

  it("credits and fees are the partner's own; fees come newest first, page by page", async () => {
    const me = await world.login("me")
    const other = await world.login("other")
    await createAdminUser(getContainer())
    const admin = await getAuthHeaders(api)
    await api.post(`/admin/partners/${me.id}/credits`, { amount: 500, reason: "Paid early" }, admin)
    await api.post(`/admin/partners/${other.id}/credits`, { amount: 900, reason: "Theirs" }, admin)
    const credits = (await api.get("/partners/credits", me.headers)).data
    expect(credits.credits.map((c: any) => c.reason)).toEqual(["Paid early"])

    const billing: any = getContainer().resolve(PARTNER_BILLING_MODULE)
    const fee = (partner_id: string, order_id: string) =>
      billing.createPartnerFees({
        partner_id, order_id, order_total: 1000, currency_code: "inr", fee_basis: "percentage", fee_rate: 200, fee_amount: 20,
        status: "accrued", accrued_at: new Date(),
      })
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    for (const [order, days] of [["order_mid", 2], ["order_old", 3], ["order_new", 1]] as const) {
      const row = await fee(me.id, order)
      await pg.raw(`update partner_fee set created_at = now() - (? || ' days')::interval where id = ?`, [String(days), row.id])
    }
    await fee(other.id, "order_theirs")

    const page = async (q: string) => (await api.get(`/partners/${me.id}/fees?${q}`, me.headers)).data
    const first = await page("limit=2&offset=0")
    expect(first.count).toBe(3)
    expect(first.fees.map((f: any) => f.order_id)).toEqual(["order_new", "order_mid"])
    expect((await page("limit=2&offset=2")).fees.map((f: any) => f.order_id)).toEqual(["order_old"])
    // Asking for another partner's fees by id.
    const theirs = await settle(api.get(`/partners/${other.id}/fees`, me.headers))
    expect(theirs.status).toBeGreaterThanOrEqual(400)
  })
})
