/**
 * #2732 Flow B — a seller sells a supplier's product and the supplier ships it
 * straight to the buyer, end to end through the routes the apps use:
 *
 *   seller lists their OWN product → switches drop-ship on (supplier chosen)
 *   → a buyer checks out on the store with the drop-ship courier option
 *   → the supplier sees the order (what + where, never the price)
 *   → accepts it → books the label from their own address.
 *
 * Delhivery is faked at the transport (`DELHIVERY_STUB=1`): no real waybill.
 * The carrier fulfilment provider is registered only when
 * ENABLE_CARRIER_FULFILLMENT=1 at boot, so this file sets it before the app
 * boots (each spec file boots its own app).
 */
// Tests run in one process (--runInBand): put these back after this file so
// no later spec boots with a carrier provider it did not ask for.
const FLOW_B_ENV = {
  ENABLE_CARRIER_FULFILLMENT: "1",
  DELHIVERY_API_TOKEN: "test-delhivery-token",
  DELHIVERY_STUB: "1",
} as const
const savedEnv: Record<string, string | undefined> = {}
for (const [k, v] of Object.entries(FLOW_B_ENV)) {
  savedEnv[k] = process.env[k]
  process.env[k] = v
}
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"
import { createPickupOption } from "../helpers/pickup-option"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { setupQuoteFixture, TEST_PARTNER_PASSWORD, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  describe("Flow B: drop-ship from a supplier", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()

    let seller: QuoteFixture
    let sellerHeaders: { headers: Record<string, string> }
    let storeHeaders: { headers: Record<string, string> }
    let supplier: { id: string; headers: { headers: Record<string, string> } }
    let adminHeaders: { headers: Record<string, string> }

    const makeProducer = async (partnerId: string) => {
      const plans: any = container().resolve(PARTNER_PLAN_MODULE)
      const plan = await plans.createPartnerPlans({
        name: `Producer ${partnerId}`,
        slug: `producer-${partnerId.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
        price: 2000,
        currency_code: "inr",
        features: { producer: true },
      })
      await plans.createPartnerSubscriptions({
        partner_id: partnerId,
        plan_id: plan.id,
        status: "active",
        current_period_start: new Date(),
      })
    }

    /** A supplier partner with a login and a warehouse a courier can collect from. */
    const makeSupplier = async () => {
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const email = `supplier-${unique}@jyt.test`
      await api().post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
      const l1 = await api().post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
      const p = await api().post(
        "/partners",
        { name: `Kantha Makers ${unique}`, handle: `kantha-${unique}`, admin: { email, first_name: "K", last_name: "M" } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = p.data.partner.id as string
      await (container().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
      const l2 = await api().post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })

      const stock: any = container().resolve(Modules.STOCK_LOCATION)
      const wh = await stock.createStockLocations({
        name: `Kantha workshop ${unique}`,
        address: {
          address_1: "12 Bolpur Road",
          city: "Santiniketan",
          province: "WB",
          postal_code: "731235",
          country_code: "in",
          phone: "+919000000002",
        },
      })
      const link: any = container().resolve(ContainerRegistrationKeys.LINK)
      await link.create([
        { [PARTNER_MODULE]: { partner_id: id }, [Modules.STOCK_LOCATION]: { stock_location_id: wh.id } },
      ])
      return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    /** Notifications for a partner with this trigger, waiting for the async subscriber. */
    const alertsFor = async (partnerId: string, trigger: string, orderId: string, want = 1) => {
      const notifications: any = container().resolve(Modules.NOTIFICATION)
      let rows: any[] = []
      for (let i = 0; i < 40; i++) {
        rows = (await notifications.listNotifications({ receiver_id: partnerId, trigger_type: trigger })).filter(
          (n: any) => n.resource_id === orderId
        )
        if (rows.length >= want) break
        await new Promise((r) => setTimeout(r, 250))
      }
      return rows
    }

    beforeAll(async () => {
      seller = await setupQuoteFixture(api(), container)
      sellerHeaders = { headers: seller.headers }
      storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      await makeProducer(seller.partnerId)
      supplier = await makeSupplier()
      await createAdminUser(container())
      adminHeaders = await getAuthHeaders(api())
    })

    it("seller's own product: drop-ship on, buyer orders, supplier accepts and books the label", async () => {
      const productId = seller.productId as string

      // 1. N-8: the seller created this product in their own store (no
      //    artisan proposal, so no partner↔product link). Switching drop-ship
      //    on used to 404 here.
      //    The seller's cut must be 15–20%: 25% is refused before anything is set up.
      const tooMuch = await api()
        .post(
          `/partners/products/${productId}/dropship`,
          { supplier_partner_id: supplier.id, supplier_pay: { mode: "cut", cut_percent: 25 } },
          sellerHeaders
        )
        .catch((e: any) => e.response)
      expect(tooMuch.status).toBe(400)

      const on = await api()
        .post(
          `/partners/products/${productId}/dropship`,
          { supplier_partner_id: supplier.id, supplier_pay: { mode: "cut", cut_percent: 15 } },
          sellerHeaders
        )
        .catch((e: any) => e.response)
      expect(on.status).toBe(200)
      expect(on.data.dropship.supplier_partner_id).toBe(supplier.id)
      expect(on.data.dropship.supplier_pay).toEqual({ mode: "cut", cut_percent: 15 })
      const pointId = on.data.dropship.location_id as string

      const state = await api().get(`/partners/products/${productId}/dropship`, sellerHeaders)
      expect(state.data.dropship?.location_id).toBe(pointId)

      // 2. A buyer checks out on the seller's store with the drop-ship courier.
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer-${seller.unique}@jaalyantra.test`,
            items: [{ variant_id: seller.variantA.id, quantity: 1 }],
            shipping_address: {
              first_name: "Quilt",
              last_name: "Buyer",
              address_1: "4 Lal Chowk",
              city: "Srinagar",
              province: "JK",
              postal_code: "190002",
              country_code: "in",
              phone: "+919000000001",
            },
          },
          storeHeaders
        )
      ).data.cart
      const options = (await api().get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)).data
        .shipping_options as any[]
      const courier = options.find((o) => o.provider_id === "delhivery_delhivery")
      expect(courier).toBeTruthy()
      const added = await api()
        .post(`/store/carts/${cart.id}/shipping-methods`, { option_id: courier.id }, storeHeaders)
        .catch((e: any) => e.response)
      expect(added.status).toBe(200)

      const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data
        .payment_collection
      // The buyer pays online (as a PayU link would), not cash on delivery.
      await markSystemSessionPaidOutOfBand(container(), pc.id)
      const done = await api()
        .post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
        .catch((e: any) => e.response)
      expect(done.data?.type).toBe("order")
      const orderId = done.data.order.id as string

      // The maker is told at once: a bell entry and a push in the partner app.
      const alerts = await alertsFor(supplier.id, "dropship.order_placed", orderId, 3)
      // Since #3099 the maker also gets the order by email.
      expect(alerts.map((n: any) => n.channel).sort()).toEqual(["email", "feed", "push"])
      expect(alerts[0].data.title).toMatch(/^New order to ship for /)
      expect(JSON.stringify(alerts[0].data)).not.toMatch(/Quilt Buyer|Lal Chowk|unit_price/)
      // The seller is not told they have an order to ship.
      expect(await alertsFor(seller.partnerId, "dropship.order_placed", orderId, 1)).toEqual([])

      // 3. The supplier sees what to ship and where — never the price.
      const list = await api().get("/partners/dropship-shipments", supplier.headers)
      const row = list.data.shipments.find((s: any) => s.order_id === orderId)
      expect(row).toBeTruthy()
      expect(row.status).toBe("new")
      expect(row.ship_from.location_id).toBe(pointId)
      expect(row.ship_to.postal_code).toBe("190002")
      expect(row.items).toEqual([expect.objectContaining({ quantity: 1 })])
      expect(JSON.stringify(row)).not.toMatch(/unit_price|"total"|buyer-.*@jaalyantra/)

      // The seller's own login cannot read it as a supplier.
      const sellerView = await api().get("/partners/dropship-shipments", sellerHeaders)
      expect(sellerView.data.shipments.some((s: any) => s.order_id === orderId)).toBe(false)

      // 4. Supplier accepts, then books the label from their address (stubbed carrier).
      const accepted = await api().post(`/partners/dropship-shipments/${orderId}/accept`, {}, supplier.headers)
      expect(accepted.data.shipment.status).toBe("accepted")

      const label = await api()
        .post(
          `/partners/dropship-shipments/${orderId}/label`,
          { carrier: "delhivery", weight_grams: 900, dimensions_cm: { length: 40, width: 30, height: 5 } },
          supplier.headers
        )
        .catch((e: any) => e.response)
      expect(label.status).toBe(200)
      expect(label.data.shipment.status).toBe("label_booked")
      expect(label.data.shipment.shipment.awb).toBeTruthy()

      // Read it back: the fulfilment sits at the supplier's drop-ship point.
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: ["id", "fulfillments.location_id", "fulfillments.canceled_at"],
        filters: { id: orderId },
      })
      const live = (data[0].fulfillments || []).filter((f: any) => !f.canceled_at)
      expect(live.map((f: any) => f.location_id)).toEqual([pointId])

      // 5. Money (#2732): the supplier's pay was locked on accept — the item's
      //    goods value less the seller's 15%.
      const { data: priced } = await query.graph({
        entity: "order",
        fields: ["id", "metadata", "items.id", "items.unit_price", "items.quantity", "items.is_tax_inclusive", "items.tax_lines.rate"],
        filters: { id: orderId },
      })
      const item = priced[0].items[0]
      const taxRate = (item.tax_lines || []).reduce((s: number, t: any) => s + Number(t.rate || 0), 0)
      const goods = Number(item.unit_price) * Number(item.quantity) / (item.is_tax_inclusive ? 1 + taxRate / 100 : 1)
      const owed = Math.round(goods * 0.85 * 100) / 100
      expect(owed).toBeGreaterThan(0)
      expect(priced[0].metadata.dropship_supplier_pay.total).toBe(owed)
      expect(accepted.data.supplier_pay).toEqual({ amount: owed, currency: "inr" })

      // Not owed while the parcel only has a label.
      const before = await api().get(
        `/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}`,
        adminHeaders
      )
      expect(before.data.count).toBe(0)
      const early = await api()
        .post("/admin/payment-submissions", { partner_id: supplier.id, dropship_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect(early.status).toBe(400)

      // 6. The courier collects: the shipment is marked shipped.
      const fid = label.data.shipment.shipment.fulfillment_id as string
      const shipped = await api()
        .post(
          `/admin/orders/${orderId}/fulfillments/${fid}/shipments`,
          {
            items: [{ id: item.id, quantity: item.quantity }],
            labels: [
              {
                tracking_number: label.data.shipment.shipment.awb,
                tracking_url: label.data.shipment.shipment.tracking_url || "https://example.test",
                label_url: "https://example.test/label.pdf",
              },
            ],
          },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(shipped.status).toBe(200)

      // The maker directory now shows one parcel shipped, with a pickup time.
      const dir = await api().get("/partners/dropship-makers", sellerHeaders)
      const card = dir.data.makers.find((m: any) => m.id === supplier.id)
      expect(card.record.shipped).toBe(1)
      expect(typeof card.record.avg_days_to_ship).toBe("number")

      const owedList = await api().get(
        `/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}`,
        adminHeaders
      )
      expect(owedList.data.payable_dropship).toEqual([
        expect.objectContaining({ order_id: orderId, amount: owed, claimed: 0, payable: owed, locked: true }),
      ])

      // "Who to pay" counts it.
      const whoToPay = await api().get("/admin/payment-submissions/partners-owed", adminHeaders)
      const supplierRow = whoToPay.data.partners_owed.find((r: any) => r.partner_id === supplier.id)
      expect(supplierRow?.unbilled_dropship).toBe(owed)

      // A line above what is owed is refused.
      const over = await api()
        .post(
          "/admin/payment-submissions",
          { partner_id: supplier.id, dropship_lines: [{ order_id: orderId, amount: owed + 1 }] },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(over.status).toBe(400)

      // 7. Pay it: the payout carries one drop-ship line for the whole amount.
      const payout = await api()
        .post(
          "/admin/payment-submissions",
          { partner_id: supplier.id, status: "Draft", dropship_lines: [{ order_id: orderId }] },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(payout.status).toBe(201)
      const sub = payout.data.payment_submission ?? payout.data.submission
      expect(Number(sub.total_amount)).toBe(owed)
      const line = (sub.items || []).find((i: any) => i.source_type === "dropship")
      expect(line).toEqual(expect.objectContaining({ order_id: orderId }))
      expect(Number(line.amount)).toBe(owed)

      // Nothing left owed; a second payout for the same order is refused.
      const after = await api().get(
        `/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}`,
        adminHeaders
      )
      expect(after.data.count).toBe(0)
      const again = await api()
        .post("/admin/payment-submissions", { partner_id: supplier.id, dropship_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect(again.status).toBe(400)

      // Editing the draft line above the order's amount is refused too.
      const edit = await api()
        .patch(
          `/admin/payment-submissions/${sub.id}/items/${line.id}`,
          { amount: owed + 500 },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(edit.status).toBe(400)

      // 8. The SELLER's share (gap 1): JYT took the buyer's money, so once the
      //    buyer has the quilt and the 7-day return window has passed, JYT
      //    pays the seller the price before tax less the maker's pay, less the
      //    store fee JYT accrued on the order (founder 2026-12-07).
      const billing: any = container().resolve("partner_billing")
      // The order.placed subscriber MUST have written the fee row. A hand-made
      // fallback here used to let the #2830 check below silently skip.
      const fees: any[] = await billing.listPartnerFees({ order_id: orderId })
      expect(fees.length).toBe(1)
      // Accrual charges 2% + 15% of the WHOLE order. On this drop-ship line the
      // 15% is charged on the seller's cut only (founder 2026-12-07); since #2830
      // the ledger row itself is corrected to that figure (order.placed / accept /
      // label all re-sync it) and keeps the original in metadata.accrued_fee_amount.
      const feeRow = fees[0]
      expect(feeRow.fee_type).toBe("retail_split")
      const lineGross = Number(item.unit_price) * Number(item.quantity) * (item.is_tax_inclusive ? 1 : 1 + taxRate / 100)
      const base = Number(feeRow.order_total) - lineGross + (goods - owed)
      const fee = Math.round((Number(feeRow.payment_gateway_amount) + (base * Number(feeRow.commission_bps)) / 10000) * 100) / 100
      expect(fee).toBeGreaterThan(0)
      const accruedFee = Number(feeRow.metadata?.accrued_fee_amount ?? feeRow.fee_amount)
      expect(fee).toBeLessThan(accruedFee)
      // The ledger already says the corrected fee: what the payout deducts.
      expect(Number(feeRow.fee_amount)).toBeCloseTo(fee, 2)
      expect(feeRow.metadata?.commission_on_seller_cut).toBe(true)
      const sellerShare = Math.round((Math.round(goods * 100) / 100 - owed - fee) * 100) / 100
      expect(sellerShare).toBeGreaterThan(100)
      const settle = (extra = "") =>
        api().get(
          `/admin/payment-submissions/settleable-store-sales?partner_id=${seller.partnerId}${extra}`,
          adminHeaders
        )

      // Shipped, not delivered: nothing owed yet.
      let pending = (await settle("&include_pending=true")).data.store_sales
      expect(pending.find((r: any) => r.order_id === orderId)).toEqual(
        expect.objectContaining({ status: "awaiting_delivery", payable: 0 })
      )
      const tooSoon = await api()
        .post("/admin/payment-submissions", { partner_id: seller.partnerId, store_sale_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect(tooSoon.status).toBe(400)

      // Delivered today: inside the return window, still nothing owed.
      const delivered = await api()
        .post(`/admin/orders/${orderId}/fulfillments/${fid}/mark-as-delivered`, {}, adminHeaders)
        .catch((e: any) => e.response)
      expect(delivered.status).toBe(200)
      pending = (await settle("&include_pending=true")).data.store_sales
      expect(pending.find((r: any) => r.order_id === orderId)).toEqual(
        expect.objectContaining({ status: "return_window", payable: 0 })
      )
      expect((await settle()).data.count).toBe(0)

      // Eight days on: payable, and "Who to pay" counts it for the seller.
      const knex: any = container().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await knex("fulfillment")
        .where({ id: fid })
        .update({ delivered_at: new Date(Date.now() - 8 * 86400000) })
      const due = (await settle()).data.store_sales
      expect(due).toEqual([
        expect.objectContaining({
          order_id: orderId,
          status: "payable",
          collected_by: "jyt",
          maker_pay: owed,
          fee,
          amount: sellerShare,
          payable: sellerShare,
        }),
      ])
      const owedRows = await api().get("/admin/payment-submissions/partners-owed", adminHeaders)
      const sellerOwed = owedRows.data.partners_owed.find((r: any) => r.partner_id === seller.partnerId)
      expect(sellerOwed?.unbilled_store_sales).toBe(sellerShare)

      // Pay the seller; a second payout for the same sale is refused.
      const sellerPayout = await api()
        .post(
          "/admin/payment-submissions",
          { partner_id: seller.partnerId, status: "Draft", store_sale_lines: [{ order_id: orderId }] },
          adminHeaders
        )
        .catch((e: any) => e.response)
      expect(sellerPayout.status).toBe(201)
      const sellerSub = sellerPayout.data.payment_submission ?? sellerPayout.data.submission
      expect(Number(sellerSub.total_amount)).toBe(sellerShare)
      expect((sellerSub.items || []).find((i: any) => i.source_type === "store_sale")).toEqual(
        expect.objectContaining({ order_id: orderId })
      )
      expect((await settle()).data.count).toBe(0)
      const twice = await api()
        .post("/admin/payment-submissions", { partner_id: seller.partnerId, store_sale_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect(twice.status).toBe(400)

      // The buyer is refunded ₹100 AFTER the seller's payout: a credit opens for
      // ₹100, to come off the seller's next payout. The maker's pay is untouched.
      const { data: pays } = await query.graph({
        entity: "order",
        fields: ["id", "payment_collections.payments.id"],
        filters: { id: orderId },
      })
      const paymentId = pays[0].payment_collections[0].payments[0].id
      // The test marks the payment paid out of band, which records no capture.
      await api().post(`/admin/payments/${paymentId}/capture`, {}, adminHeaders).catch((e: any) => e.response)
      const refund = await api()
        .post(`/admin/payments/${paymentId}/refund`, { amount: 100 }, adminHeaders)
        .catch((e: any) => e.response)
      expect(refund.status).toBe(200)
      const internal: any = container().resolve("internal_payments")
      let credits: any[] = []
      for (let i = 0; i < 40; i++) {
        credits = (await internal.listPartnerCredits({})).filter((c: any) => c.metadata?.store_sale_order_id === orderId)
        if (credits.length) break
        await new Promise((r) => setTimeout(r, 250))
      }
      expect(credits.map((c: any) => [Number(c.amount), c.status])).toEqual([[100, "Open"]])
      const { data: linked } = await query.graph({
        entity: "partner",
        fields: ["id", "partner_credits.id"],
        filters: { id: seller.partnerId },
      }).catch(() => ({ data: [] }))
      if (linked?.[0]?.partner_credits) {
        expect(linked[0].partner_credits.map((c: any) => c.id)).toContain(credits[0].id)
      }
      const makerAfter = await api().get(
        `/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}&include_paid=true`,
        adminHeaders
      )
      expect(makerAfter.data.payable_dropship.find((r: any) => r.order_id === orderId).amount).toBe(owed)

      // The maker cannot bill the seller's sale as a store sale.
      const wrongPartner = await api()
        .post("/admin/payment-submissions", { partner_id: supplier.id, store_sale_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect(wrongPartner.status).toBe(400)
    })

    it("seller took the money into their own account: the maker still ships, JYT owes nothing", async () => {
      // The runner restores the DB before each test: switch drop-ship on again.
      const on = await api().post(
        `/partners/products/${seller.productId}/dropship`,
        { supplier_partner_id: supplier.id },
        sellerHeaders
      )
      expect(on.data.dropship.supplier_pay).toEqual({ mode: "cut", cut_percent: 20 })
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer2-${seller.unique}@jaalyantra.test`,
            items: [{ variant_id: seller.variantA.id, quantity: 1 }],
            shipping_address: {
              first_name: "Own",
              last_name: "Gateway",
              address_1: "9 MG Road",
              city: "Bengaluru",
              province: "KA",
              postal_code: "560001",
              country_code: "in",
              phone: "+919000000003",
            },
          },
          storeHeaders
        )
      ).data.cart
      const options = (await api().get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)).data
        .shipping_options as any[]
      const courier = options.find((o) => o.provider_id === "delhivery_delhivery")
      await api().post(`/store/carts/${cart.id}/shipping-methods`, { option_id: courier.id }, storeHeaders)
      const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data
        .payment_collection
      await markSystemSessionPaidOutOfBand(container(), pc.id)
      const done = await api().post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
      expect(done.data?.type).toBe("order")
      const orderId = done.data.order.id as string

      // The payment went through the seller's OWN PayU merchant key — the
      // marker the PayU provider writes for a partner-routed payment.
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data: paid } = await query.graph({
        entity: "order",
        fields: ["id", "payment_collections.payments.id", "payment_collections.payments.data"],
        filters: { id: orderId },
      })
      const payment = paid[0].payment_collections[0].payments[0]
      expect(payment).toBeTruthy()
      const knex: any = container().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await knex("payment")
        .where({ id: payment.id })
        .update({ data: JSON.stringify({ ...(payment.data || {}), partner_merchant_key: "seller-own-key" }) })

      // Not accepted after a day: ONE reminder, however often the job runs.
      const { remindMakersOfWaitingOrders } = await import("../../src/lib/dropship-maker-alerts")
      const later = new Date(Date.now() + 25 * 3600000)
      expect(await remindMakersOfWaitingOrders(container(), { now: new Date(Date.now() + 3600000) })).toEqual([])
      await remindMakersOfWaitingOrders(container(), { now: later })
      await remindMakersOfWaitingOrders(container(), { now: later })
      const reminders = await alertsFor(supplier.id, "dropship.order_reminder", orderId, 2)
      expect(reminders.map((n: any) => n.channel).sort()).toEqual(["feed", "push"])
      expect(reminders[0].data.title).toMatch(/^Still waiting: order #/)

      // The maker's side works exactly as before.
      const accepted = await api().post(`/partners/dropship-shipments/${orderId}/accept`, {}, supplier.headers)
      expect(accepted.data.shipment.status).toBe("accepted")
      const label = await api().post(
        `/partners/dropship-shipments/${orderId}/label`,
        { carrier: "delhivery", weight_grams: 900 },
        supplier.headers
      )
      expect(label.data.shipment.status).toBe("label_booked")
      const { data: o } = await query.graph({
        entity: "order",
        fields: ["id", "items.id", "items.quantity"],
        filters: { id: orderId },
      })
      const shipped = await api().post(
        `/admin/orders/${orderId}/fulfillments/${label.data.shipment.shipment.fulfillment_id}/shipments`,
        {
          items: [{ id: o[0].items[0].id, quantity: o[0].items[0].quantity }],
          labels: [
            {
              tracking_number: label.data.shipment.shipment.awb,
              tracking_url: "https://example.test",
              label_url: "https://example.test/label.pdf",
            },
          ],
        },
        adminHeaders
      )
      expect(shipped.status).toBe(200)

      // Shipped — but JYT never held the money, so nothing is owed by JYT.
      const owedList = await api().get(
        `/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}&include_paid=true`,
        adminHeaders
      )
      const row = owedList.data.payable_dropship.find((r: any) => r.order_id === orderId)
      expect(row).toEqual(expect.objectContaining({ collected_by: "seller", payable: 0, status: "shipped" }))
      expect(row.amount).toBeGreaterThan(0)

      const open = await api().get(`/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}`, adminHeaders)
      expect(open.data.payable_dropship.some((r: any) => r.order_id === orderId)).toBe(false)

      const refused = await api()
        .post("/admin/payment-submissions", { partner_id: supplier.id, dropship_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/seller's own/)

      // The seller already has this money: JYT owes them nothing for it either.
      const sellerRows = await api().get(
        `/admin/payment-submissions/settleable-store-sales?partner_id=${seller.partnerId}&include_pending=true`,
        adminHeaders
      )
      expect(sellerRows.data.store_sales.find((r: any) => r.order_id === orderId)).toEqual(
        expect.objectContaining({ status: "seller_collected", collected_by: "seller", payable: 0 })
      )
    })

    it("the buyer paid the seller in cash at the seller's own place: JYT does not pay the maker", async () => {
      await api().post(`/partners/products/${seller.productId}/dropship`, { supplier_partner_id: supplier.id }, sellerHeaders)
      const pickup = await createPickupOption(container(), seller.locationId, `cash ${seller.unique}`, seller.productId)
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer-cash-${seller.unique}@jaalyantra.test`,
            items: [{ variant_id: seller.variantA.id, quantity: 1 }],
            shipping_address: {
              first_name: "Cash",
              last_name: "Buyer",
              address_1: "9 MG Road",
              city: "Bengaluru",
              province: "KA",
              postal_code: "560001",
              country_code: "in",
              phone: "+919000000003",
            },
          },
          storeHeaders
        )
      ).data.cart
      await api().post(`/store/carts/${cart.id}/shipping-methods`, { option_id: pickup }, storeHeaders)
      const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data
        .payment_collection
      await api().post(
        `/store/payment-collections/${pc.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        storeHeaders
      )
      const done = await api().post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
      expect(done.data?.type).toBe("order")
      const orderId = done.data.order.id as string

      // The maker sends it, so their pay is worked out as always.
      await api().post(`/partners/dropship-shipments/${orderId}/accept`, {}, supplier.headers)
      const label = await api().post(
        `/partners/dropship-shipments/${orderId}/label`,
        { carrier: "delhivery", weight_grams: 900 },
        supplier.headers
      )
      const knex: any = container().resolve(ContainerRegistrationKeys.PG_CONNECTION)
      await knex("fulfillment")
        .where({ id: label.data.shipment.shipment.fulfillment_id })
        .update({ shipped_at: new Date() })

      const owed = await api().get(
        `/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}&include_paid=true`,
        adminHeaders
      )
      const row = owed.data.payable_dropship.find((r: any) => r.order_id === orderId)
      expect(row).toEqual(expect.objectContaining({ collected_by: "seller", payable: 0, status: "shipped" }))
      expect(row.amount).toBeGreaterThan(0)

      // Staff write the payment down: it may be JYT that has it, so the maker's pay is not dropped.
      const { data: paid } = await (container().resolve(ContainerRegistrationKeys.QUERY) as any).graph({
        entity: "order",
        fields: ["payment_collections.payments.id"],
        filters: { id: orderId },
      })
      await api().post(`/admin/payments/${paid[0].payment_collections[0].payments[0].id}/capture`, {}, adminHeaders)
      const makerRow = async () =>
        (
          await api().get(`/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}`, adminHeaders)
        ).data.payable_dropship.find((r: any) => r.order_id === orderId)
      expect(await makerRow()).toMatchObject({ collected_by: "unsure", payable: 0, amount: row.amount })
      const refused = await api()
        .post("/admin/payment-submissions", { partner_id: supplier.id, dropship_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect([refused.status, refused.data.message]).toEqual([400, expect.stringMatching(/Say who holds it first/)])

      await api().post(`/admin/orders/${orderId}/cash-holder`, { held_by: "jyt" }, adminHeaders)
      expect(await makerRow()).toMatchObject({ collected_by: "jyt", payable: row.amount })
    })

    it("order edited after the maker accepted: their pay follows; money paid outside JYT is never owed twice", async () => {
      const on = await api().post(
        `/partners/products/${seller.productId}/dropship`,
        { supplier_partner_id: supplier.id },
        sellerHeaders
      )
      expect(on.data.dropship.supplier_pay).toEqual({ mode: "cut", cut_percent: 20 })
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer3-${seller.unique}@jaalyantra.test`,
            items: [{ variant_id: seller.variantA.id, quantity: 1 }],
            shipping_address: {
              first_name: "Edit",
              last_name: "Later",
              address_1: "4 Brigade Road",
              city: "Bengaluru",
              province: "KA",
              postal_code: "560049",
              country_code: "in",
              phone: "+919000000004",
            },
          },
          storeHeaders
        )
      ).data.cart
      const options = (await api().get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)).data
        .shipping_options as any[]
      const courier = options.find((o) => o.provider_id === "delhivery_delhivery")
      await api().post(`/store/carts/${cart.id}/shipping-methods`, { option_id: courier.id }, storeHeaders)
      const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data
        .payment_collection
      await markSystemSessionPaidOutOfBand(container(), pc.id)
      const done = await api().post(`/store/carts/${cart.id}/complete`, {}, storeHeaders)
      const orderId = done.data.order.id as string

      // The maker accepts: their pay is locked at one quilt.
      const accepted = await api().post(`/partners/dropship-shipments/${orderId}/accept`, {}, supplier.headers)
      const one = accepted.data.supplier_pay.amount as number
      expect(one).toBeGreaterThan(0)

      // The buyer wants two. Staff edit the order: 1 → 2, and confirm.
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const readPay = async () =>
        (await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: orderId } })).data[0].metadata
          .dropship_supplier_pay
      const itemId = done.data.order.items[0].id as string
      const edit = (await api().post("/admin/order-edits", { order_id: orderId }, adminHeaders)).data.order_change
      await api().post(`/admin/order-edits/${orderId}/items/item/${itemId}`, { quantity: 2 }, adminHeaders)
      await api().post(`/admin/order-edits/${orderId}/request`, {}, adminHeaders)
      const confirmed = await api().post(`/admin/order-edits/${orderId}/confirm`, {}, adminHeaders)
      expect(confirmed.status).toBe(200)
      expect(edit).toBeTruthy()

      let pay: any
      for (let i = 0; i < 40; i++) {
        pay = await readPay()
        if (pay?.revisions?.length) break
        await new Promise((r) => setTimeout(r, 250))
      }
      const two = Math.round(one * 2 * 100) / 100
      expect(pay.total).toBe(two)
      expect(pay.lines[0].quantity).toBe(2)
      expect(pay.revisions).toEqual([expect.objectContaining({ from_total: one, to_total: two })])

      // The maker was also paid ₹(two + 500) outside JYT, by bank transfer.
      const outside = Math.round((two + 500) * 100) / 100
      const orders: any = container().resolve(Modules.ORDER)
      const meta = (await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: orderId } })).data[0]
        .metadata
      await orders.updateOrders(orderId, {
        metadata: {
          ...meta,
          supplier_payment: {
            amount: outside,
            currency_code: "inr",
            supplier_partner_id: supplier.id,
            reference: "BANK-REF-1",
            paid_on: "2026-12-03",
          },
        },
      })

      // Ship it.
      const label = await api().post(
        `/partners/dropship-shipments/${orderId}/label`,
        { carrier: "delhivery", weight_grams: 1800 },
        supplier.headers
      )
      const shipped = await api().post(
        `/admin/orders/${orderId}/fulfillments/${label.data.shipment.shipment.fulfillment_id}/shipments`,
        {
          items: [{ id: itemId, quantity: 2 }],
          labels: [{ tracking_number: label.data.shipment.shipment.awb, tracking_url: "https://example.test", label_url: "https://example.test/l.pdf" }],
        },
        adminHeaders
      )
      expect(shipped.status).toBe(200)

      // Shipped, worth `two` to the maker, but they already got more: nothing owed.
      const owedList = await api().get(
        `/admin/payment-submissions/payable-dropship?partner_id=${supplier.id}&include_paid=true`,
        adminHeaders
      )
      const row = owedList.data.payable_dropship.find((r: any) => r.order_id === orderId)
      expect(row).toEqual(expect.objectContaining({ amount: two, paid_outside: outside, payable: 0 }))
      const refused = await api()
        .post("/admin/payment-submissions", { partner_id: supplier.id, dropship_lines: [{ order_id: orderId }] }, adminHeaders)
        .catch((e: any) => e.response)
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/paid outside JYT/)

      // The seller's share comes down by what the maker actually got.
      const sellerRows = await api().get(
        `/admin/payment-submissions/settleable-store-sales?partner_id=${seller.partnerId}&include_pending=true`,
        adminHeaders
      )
      const sale = sellerRows.data.store_sales.find((r: any) => r.order_id === orderId)
      expect(sale.maker_pay).toBe(outside)
      expect(sale.fee).toBeGreaterThan(0)
      expect(sale.amount).toBe(Math.max(0, Math.round((sale.goods - outside - sale.fee) * 100) / 100))
    })

    it("sellers find makers in the directory; a maker can hide", async () => {
      const list = await api().get("/partners/dropship-makers", sellerHeaders)
      expect(list.data.producer).toBe(true)
      const card = list.data.makers.find((m: any) => m.id === supplier.id)
      // Town and state, never the street; "New" until they ship.
      expect(card).toEqual(
        expect.objectContaining({ city: "Santiniketan", state: "WB", record: { shipped: 0, avg_days_to_ship: null } })
      )
      expect(JSON.stringify(card)).not.toMatch(/Bolpur Road|731235|\+919000000002/)
      // Never the seller themselves.
      expect(list.data.makers.some((m: any) => m.id === seller.partnerId)).toBe(false)

      // Search by place.
      const byPlace = await api().get("/partners/dropship-makers?q=santiniketan", sellerHeaders)
      expect(byPlace.data.makers.map((m: any) => m.id)).toContain(supplier.id)
      const none = await api().get("/partners/dropship-makers?q=zzzz-nowhere", sellerHeaders)
      expect(none.data.makers).toEqual([])

      // The maker hides: gone from the directory, and can't be chosen for a new product.
      const hide = await api().post("/partners/capabilities/settings", { dropship_listed: false }, supplier.headers)
      expect(hide.data.settings.dropship_listed).toBe(false)
      const hidden = await api().get("/partners/dropship-makers", sellerHeaders)
      expect(hidden.data.makers.some((m: any) => m.id === supplier.id)).toBe(false)
      const refused = await api()
        .post(`/partners/products/${seller.productId}/dropship`, { supplier_partner_id: supplier.id }, sellerHeaders)
        .catch((e: any) => e.response)
      expect(refused.status).toBe(400)
      expect(JSON.stringify(refused.data)).toMatch(/isn't taking drop-ship orders/)

      // Shown again: choosable again.
      await api().post("/partners/capabilities/settings", { dropship_listed: true }, supplier.headers)
      const on = await api().post(
        `/partners/products/${seller.productId}/dropship`,
        { supplier_partner_id: supplier.id },
        sellerHeaders
      )
      expect(on.data.dropship.supplier_partner_id).toBe(supplier.id)

      // Hiding later does not break a product already shipping from them.
      await api().post("/partners/capabilities/settings", { dropship_listed: false }, supplier.headers)
      const resave = await api()
        .post(
          `/partners/products/${seller.productId}/dropship`,
          { supplier_partner_id: supplier.id, supplier_pay: { mode: "cut", cut_percent: 18 } },
          sellerHeaders
        )
        .catch((e: any) => e.response)
      expect(resave.status).toBe(200)
    })
  })
})
