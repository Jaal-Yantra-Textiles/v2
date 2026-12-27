/**
 * Drop-ship on a SHARED store when the order does not go to plan — the edges
 * partner-dropship-flow.spec (the happy path, own-key money, an edit after
 * accept, the directory) does not reach:
 *
 *   1. The maker cannot decline a shared-store order from their app (that is
 *      for orders from a dedicated instance); the order stays theirs to ship.
 *   2. The buyer's order is cancelled after the maker accepted: it leaves the
 *      maker's list, no label can be booked on it, nothing is ever owed.
 *   3. Cancelled after the label: the fulfilment is cancelled first (Medusa
 *      will not cancel an order with a live one), then the order; still
 *      nothing owed, and a payout line for it is refused.
 *
 * Messages: the maker hears of a new order once (bell + push). Nobody tells
 * the maker an order they took on was cancelled — counted here so a change is
 * seen (the order simply disappears from their list).
 *
 * Stand-ins: Delhivery (`DELHIVERY_STUB=1`); the buyer's payment is marked paid
 * out of band (as a PayU link would).
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/dropship-cancel-scenario.spec.ts
 */
// The carrier fulfilment provider is registered only when this is set at
// boot; put it back after this file (tests share one process).
const FLOW_B_ENV = { ENABLE_CARRIER_FULFILLMENT: "1", DELHIVERY_API_TOKEN: "test-delhivery-token", DELHIVERY_STUB: "1" } as const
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
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { setupQuoteFixture, TEST_PARTNER_PASSWORD, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { PARTNER_MODULE } from "../../src/modules/partner"
import { PARTNER_PLAN_MODULE } from "../../src/modules/partner-plan"

jest.setTimeout(240 * 1000)

setupSharedTestSuite(() => {
  describe("drop-ship on a shared store: decline and cancel", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const attempt = (p: Promise<any>) => p.then((r) => r, (e) => e.response)

    let seller: QuoteFixture
    let sellerHeaders: { headers: Record<string, string> }
    let storeHeaders: { headers: Record<string, string> }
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
      await plans.createPartnerSubscriptions({ partner_id: partnerId, plan_id: plan.id, status: "active", current_period_start: new Date() })
    }

    /** A maker with a login and a warehouse a courier can collect from. */
    const makeMaker = async () => {
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const email = `dsc-${unique}@jyt.test`
      await api().post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
      const l1 = await api().post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
      const p = await api().post(
        "/partners",
        { name: `Kantha Makers ${unique}`, handle: `dsc-${unique}`, admin: { email, first_name: "K", last_name: "M" } },
        { headers: { Authorization: `Bearer ${l1.data.token}` } }
      )
      const id = p.data.partner.id as string
      await (container().resolve(PARTNER_MODULE) as any).updatePartners({ id, status: "active" })
      const l2 = await api().post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
      const stock: any = container().resolve(Modules.STOCK_LOCATION)
      const wh = await stock.createStockLocations({
        name: `Kantha workshop ${unique}`,
        address: { address_1: "12 Bolpur Road", city: "Santiniketan", province: "WB", postal_code: "731235", country_code: "in", phone: "+919000000002" },
      })
      const link: any = container().resolve(ContainerRegistrationKeys.LINK)
      await link.create([{ [PARTNER_MODULE]: { partner_id: id }, [Modules.STOCK_LOCATION]: { stock_location_id: wh.id } }])
      return { id, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    /** Every app message one partner got: [channel, trigger, resource], oldest first. */
    const heard = async (partnerId: string) => {
      const n: any = container().resolve(Modules.NOTIFICATION)
      const rows = (await n.listNotifications({ receiver_id: partnerId }, { take: 500, order: { created_at: "ASC" } })) as any[]
      return rows.map((r) => [r.channel, r.trigger_type, r.resource_id])
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const heardOrder = async (partnerId: string, orderId: string, want: number) => {
      let out: any[] = []
      for (let i = 0; i < 40; i++) {
        out = (await heard(partnerId)).filter(([, , res]) => res === orderId)
        if (out.length >= want) break
        await sleep(250)
      }
      return out
    }

    /** Drop-ship on for the seller's product with this maker, a buyer pays, the order lands. */
    const orderFromMaker = async (maker: { id: string }) => {
      const on = await attempt(
        api().post(
          `/partners/products/${seller.productId}/dropship`,
          { supplier_partner_id: maker.id, supplier_pay: { mode: "cut", cut_percent: 15 } },
          sellerHeaders
        )
      )
      expect(on.status).toBe(200)
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer-${seller.unique}@jaalyantra.test`,
            items: [{ variant_id: seller.variantA.id, quantity: 2 }],
            shipping_address: {
              first_name: "Quilt", last_name: "Buyer", address_1: "4 Lal Chowk", city: "Srinagar",
              province: "JK", postal_code: "190002", country_code: "in", phone: "+919000000001",
            },
          },
          storeHeaders
        )
      ).data.cart
      const options = (await api().get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)).data.shipping_options as any[]
      const courier = options.find((o) => o.provider_id === "delhivery_delhivery")
      expect(courier).toBeTruthy()
      expect((await attempt(api().post(`/store/carts/${cart.id}/shipping-methods`, { option_id: courier.id }, storeHeaders))).status).toBe(200)
      const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data.payment_collection
      await markSystemSessionPaidOutOfBand(container(), pc.id)
      const done = await attempt(api().post(`/store/carts/${cart.id}/complete`, {}, storeHeaders))
      expect(done.data?.type).toBe("order")
      return done.data.order.id as string
    }

    const myShipment = async (maker: { headers: any }, orderId: string) =>
      ((await api().get("/partners/dropship-shipments", maker.headers)).data.shipments as any[]).find((s) => s.order_id === orderId)
    const payable = async (makerId: string) =>
      (await api().get(`/admin/payment-submissions/payable-dropship?partner_id=${makerId}&include_paid=true`, adminHeaders)).data
    const NEW_ORDER = [
      ["feed", "dropship.order_placed"],
      ["push", "dropship.order_placed"],
    ]

    beforeAll(async () => {
      seller = await setupQuoteFixture(api(), container)
      sellerHeaders = { headers: seller.headers }
      storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      await makeProducer(seller.partnerId)
      await createAdminUser(container())
      adminHeaders = await getAuthHeaders(api())
    })

    it("a shared-store order cannot be declined from the maker's app; cancelled after accept it leaves their list and is never owed, and nobody tells them", async () => {
      const maker = await makeMaker()
      const orderId = await orderFromMaker(maker)

      // The maker hears of it once: bell + push.
      expect((await heardOrder(maker.id, orderId, 2)).map(([c, t]) => [c, t])).toEqual(NEW_ORDER)

      // Decline is for orders from a dedicated instance; here it is refused,
      // with a way out, and the order is still theirs.
      const declined = await attempt(api().post(`/partners/dropship-shipments/${orderId}/decline`, { reason: "Out of indigo" }, maker.headers))
      expect(declined.status).toBe(400)
      expect(declined.data.message).toMatch(/cannot be declined here/)
      expect((await myShipment(maker, orderId))?.status).toBe("new")

      // Accepted: the pay is fixed (2 pieces, the seller keeps 15%)…
      const accepted = await api().post(`/partners/dropship-shipments/${orderId}/accept`, {}, maker.headers)
      expect(accepted.data.shipment.status).toBe("accepted")
      const locked = accepted.data.supplier_pay.amount as number
      expect(locked).toBeGreaterThan(0)
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data: [ord] } = await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: orderId } })
      expect(ord.metadata.dropship_supplier_pay.total).toBe(locked)

      // …then the buyer's order is cancelled before any label.
      const before = await heard(maker.id)
      const cancelled = await attempt(api().post(`/admin/orders/${orderId}/cancel`, {}, adminHeaders))
      expect(cancelled.status).toBe(200)

      // Gone from the maker's list; no label can be booked on it.
      expect(await myShipment(maker, orderId)).toBeUndefined()
      const label = await attempt(
        api().post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "delhivery", weight_grams: 900, dimensions_cm: { length: 40, width: 30, height: 5 } }, maker.headers)
      )
      expect(label.status).toBe(404)

      // Never owed, even with paid lines counted; a payout line is refused.
      const owed = await payable(maker.id)
      expect(owed.count).toBe(0)
      const line = await attempt(api().post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: orderId }] }, adminHeaders))
      expect(line.status).toBe(400)
      expect(line.data.message).toMatch(/not a drop-ship order this partner has shipped/)

      // Nobody tells the maker the order they took on was cancelled.
      await sleep(2000)
      expect(await heard(maker.id)).toEqual(before)
    })

    it("cancelled after the label: the fulfilment goes first, then the order; the parcel is never owed and a payout line is refused", async () => {
      const maker = await makeMaker()
      const orderId = await orderFromMaker(maker)
      await heardOrder(maker.id, orderId, 2)
      await api().post(`/partners/dropship-shipments/${orderId}/accept`, {}, maker.headers)
      const label = await attempt(
        api().post(`/partners/dropship-shipments/${orderId}/label`, { carrier: "delhivery", weight_grams: 900, dimensions_cm: { length: 40, width: 30, height: 5 } }, maker.headers)
      )
      expect(label.status).toBe(200)
      expect(label.data.shipment.status).toBe("label_booked")
      const fid = label.data.shipment.shipment.fulfillment_id as string
      expect(fid).toBeTruthy()

      // Medusa refuses to cancel an order with a live fulfilment.
      const tooEarly = await attempt(api().post(`/admin/orders/${orderId}/cancel`, {}, adminHeaders))
      expect(tooEarly.status).toBeGreaterThanOrEqual(400)

      // The label's fulfilment is cancelled, then the order.
      const fc = await attempt(api().post(`/admin/orders/${orderId}/fulfillments/${fid}/cancel`, {}, adminHeaders))
      expect(fc.status).toBe(200)
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data: [afterFc] } = await query.graph({ entity: "order", fields: ["id", "fulfillments.id", "fulfillments.canceled_at"], filters: { id: orderId } })
      expect(afterFc.fulfillments.find((f: any) => f.id === fid).canceled_at).toBeTruthy()
      const before = await heard(maker.id)
      const cancelled = await attempt(api().post(`/admin/orders/${orderId}/cancel`, {}, adminHeaders))
      expect(cancelled.status).toBe(200)

      // Off the maker's list; never owed; a payout line is refused.
      expect(await myShipment(maker, orderId)).toBeUndefined()
      expect((await payable(maker.id)).count).toBe(0)
      const line = await attempt(api().post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: orderId }] }, adminHeaders))
      expect(line.status).toBe(400)
      expect(line.data.message).toMatch(/not a drop-ship order this partner has shipped/)
      await sleep(2000)
      expect(await heard(maker.id)).toEqual(before)
    })
  })
})
