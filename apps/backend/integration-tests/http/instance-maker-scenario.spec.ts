/**
 * #3062 — THE WHOLE STORY, through the real routes, in one process that plays
 * both sides:
 *
 *   - the seller's DEDICATED INSTANCE: their store, product, buyer checkout,
 *     and the code that talks to JYT over the link;
 *   - JYT: staff, the maker, the seller's balance, the courier booking.
 *
 * The instance side really signs link tokens and really calls this server's
 * `/link/*` routes over HTTP (`JYT_LINK_URL` points back at the test server).
 * Only the courier is a stand-in.
 */
import { generateKeyPairSync } from "node:crypto"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { setupQuoteFixture, TEST_PARTNER_PASSWORD, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"
import { __resetLinkJtis, linkRequest } from "../../src/lib/jyt-link"
import { remindSilentMakers, syncMakerOrderTracking } from "../../src/lib/jyt-link-maker-shipments"
import { sendMakerOrder, sweepMakerOrders } from "../../src/lib/jyt-maker-fulfilment"
import { receiveMakerStock } from "../../src/lib/jyt-maker-stock"
import { reportOrderReferral, sweepOrderReferrals } from "../../src/lib/jyt-order-referral"
import { JYT_LINK_MODULE } from "../../src/modules/jyt_link"
import { PARTNER_MODULE } from "../../src/modules/partner"

const mockCarrier = {
  createShipment: jest.fn(),
  cancelShipment: jest.fn(),
  getRates: jest.fn(),
  getLabel: jest.fn(),
  track: jest.fn(),
}
jest.mock("../../src/modules/shipping-providers/resolver", () => ({
  ...jest.requireActual("../../src/modules/shipping-providers/resolver"),
  resolveShippingProvider: jest.fn(async () => mockCarrier),
}))

jest.setTimeout(240 * 1000)

const ENV_KEYS = [
  "JYT_INSTANCE_PROFILE",
  "JYT_DEDICATED_INSTANCES",
  "JYT_LINK_PRIVATE_KEY",
  "JYT_INSTANCE_AUDIENCE",
  "JYT_LINK_PARTNER_ID",
  "JYT_LINK_URL",
] as const
const SAVED = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]))
const AUDIENCE = "seller-instance.test"

setupSharedTestSuite(() => {
  describe("a seller on a dedicated instance sells what a JYT maker ships (#3062)", () => {
    const api = () => getSharedTestEnv().api
    const container = () => getSharedTestEnv().getContainer()
    const attempt = async (p: Promise<any>) => {
      try {
        const r = await p
        return { status: r.status as number, data: r.data }
      } catch (e: any) {
        return { status: e.response?.status as number, data: e.response?.data }
      }
    }

    let seller: QuoteFixture
    let sellerHeaders: { headers: Record<string, string> }
    let storeHeaders: { headers: Record<string, string> }
    let maker: { id: string; name: string; headers: { headers: Record<string, string> } }
    let admin: { headers: Record<string, string> }
    let workshopId: string
    let agreementId: string
    let jytUrl: string

    const linkUp = () => {
      process.env.JYT_LINK_URL = jytUrl
    }
    const linkDown = () => {
      // Nothing listens here: JYT "cannot be reached".
      process.env.JYT_LINK_URL = "http://127.0.0.1:9"
    }

    const makeMaker = async () => {
      const unique = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
      const email = `maker-${unique}@jyt.test`
      await api().post("/auth/partner/emailpass/register", { email, password: TEST_PARTNER_PASSWORD })
      const l1 = await api().post("/auth/partner/emailpass", { email, password: TEST_PARTNER_PASSWORD })
      const name = `Kantha Makers ${unique}`
      const p = await api().post(
        "/partners",
        { name, handle: `kantha-${unique}`, admin: { email, first_name: "K", last_name: "M" } },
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
      workshopId = wh.id
      return { id, name, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
    }

    /** A real buyer checkout on the seller's storefront. Returns the order id. */
    const buyerOrders = async (what: number | Array<{ variant_id: string; quantity: number }>) => {
      const items = typeof what === "number" ? [{ variant_id: seller.variantA.id, quantity: what }] : what
      const cart = (
        await api().post(
          "/store/carts",
          {
            region_id: seller.regionId,
            email: `buyer-${seller.unique}@jaalyantra.test`,
            items,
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
      const options = (await api().get(`/store/shipping-options?cart_id=${cart.id}`, storeHeaders)).data.shipping_options as any[]
      expect(options.length).toBeGreaterThan(0)
      const added = await attempt(api().post(`/store/carts/${cart.id}/shipping-methods`, { option_id: options[0].id }, storeHeaders))
      expect(added.status).toBe(200)
      const pc = (await api().post("/store/payment-collections", { cart_id: cart.id }, storeHeaders)).data.payment_collection
      await markSystemSessionPaidOutOfBand(container(), pc.id)
      const done = await attempt(api().post(`/store/carts/${cart.id}/complete`, {}, storeHeaders))
      expect(done.data?.type).toBe("order")
      return done.data.order.id as string
    }

    const makerShipping = async (orderId: string) =>
      (await api().get(`/partners/orders/${orderId}/maker-shipping`, sellerHeaders)).data.maker_shipping
    /** What the instance does by itself after an order is placed: wait for it, do not trigger it. */
    const untilHeard = async (orderId: string, want: (s: any) => boolean) => {
      let seen: any
      for (let i = 0; i < 60; i++) {
        seen = await makerShipping(orderId)
        if (want(seen)) return seen
        await new Promise((r) => setTimeout(r, 250))
      }
      return seen
    }
    const checkNow = async (orderId: string) =>
      (await api().post(`/partners/orders/${orderId}/maker-shipping`, {}, sellerHeaders)).data.maker_shipping
    const makerList = async () => (await api().get("/partners/dropship-shipments", maker.headers)).data.shipments as any[]
    const fulfilments = async (orderId: string) => {
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "order",
        fields: [
          "id",
          "fulfillments.id",
          "fulfillments.canceled_at",
          "fulfillments.shipped_at",
          "fulfillments.delivered_at",
          "fulfillments.data",
          "fulfillments.labels.tracking_number",
          "fulfillments.items.line_item_id",
          "fulfillments.items.quantity",
        ],
        filters: { id: orderId },
      })
      return ((data?.[0]?.fulfillments || []) as any[]).filter((f) => !f.canceled_at)
    }

    beforeAll(async () => {
      jytUrl = String((api() as any).defaults?.baseURL || "").replace(/\/+$/, "")
      expect(jytUrl).toMatch(/^http/)
      seller = await setupQuoteFixture(api(), container)
      sellerHeaders = { headers: seller.headers }
      storeHeaders = { headers: { "x-publishable-api-key": seller.publishableKey } }
      maker = await makeMaker()
      await createAdminUser(container())
      admin = await getAuthHeaders(api())

      // The seller's instance: its own key, registered on JYT by its public half.
      const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" })
      delete process.env.JYT_INSTANCE_PROFILE
      process.env.JYT_LINK_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
      process.env.JYT_INSTANCE_AUDIENCE = AUDIENCE
      process.env.JYT_LINK_PARTNER_ID = seller.partnerId
      process.env.JYT_DEDICATED_INSTANCES = JSON.stringify([
        {
          partner_id: seller.partnerId,
          audience: AUDIENCE,
          api_url: `https://${AUDIENCE}`,
          instance_public_key: publicKey.export({ type: "spki", format: "pem" }).toString(),
        },
      ])
      linkUp()
      __resetLinkJtis()
    })
    afterAll(() => {
      for (const k of ENV_KEYS) {
        if (SAVED[k] === undefined) delete process.env[k]
        else process.env[k] = SAVED[k]
      }
    })
    beforeEach(() => {
      linkUp()
      for (const fn of Object.values(mockCarrier)) fn.mockReset()
      mockCarrier.getRates.mockResolvedValue([{ courier_id: 1, amount: 180, currency_code: "inr" }])
      mockCarrier.createShipment.mockResolvedValue({
        awb: "D900555",
        tracking_url: "https://track.test/D900555",
        label_url: "https://label.test/D900555.pdf",
        provider_refs: { courier_rate: 172.5 },
      })
      mockCarrier.cancelShipment.mockResolvedValue({ success: true })
      mockCarrier.getLabel.mockResolvedValue({ label_url: "https://label.test/D900555.pdf" })
    })

    /**
     * ONE test, in steps. The runner puts the database back before every test,
     * so a story split over several tests would lose what the step before it did.
     */
    const steps: Array<[string, () => Promise<void>]> = []
    const step = (name: string, run: () => Promise<void>) => steps.push([name, run])
    let orderId: string
    let makerOrderId: string

    step("1. staff make the agreement on JYT and the seller marks their product with it", async () => {
      const made = await attempt(
        api().post(
          `/admin/partners/${seller.partnerId}/link-maker-items`,
          { maker_partner_id: maker.id, title: "Kantha quilt", unit_price: 1500, weight_grams: 900, from_location_id: workshopId },
          admin
        )
      )
      expect(made.status).toBe(201)
      agreementId = made.data.agreement.id

      const before = await attempt(api().get(`/partners/products/${seller.productId}/maker-item`, sellerHeaders))
      expect(before.status).toBe(200)
      expect(before.data.maker_item).toBeNull()
      expect(before.data.available).toEqual([
        expect.objectContaining({ id: agreementId, title: "Kantha quilt", unit_price: 1500, paid_by: "partner" }),
      ])

      const wrong = await attempt(api().post(`/partners/products/${seller.productId}/maker-item`, { item_id: "lmi_not_mine" }, sellerHeaders))
      expect(wrong.status).toBe(400)
      // The maker cannot mark the seller's product.
      const notTheirs = await attempt(api().post(`/partners/products/${seller.productId}/maker-item`, { item_id: agreementId }, maker.headers))
      expect(notTheirs.status).toBeGreaterThanOrEqual(400)

      const marked = await attempt(api().post(`/partners/products/${seller.productId}/maker-item`, { item_id: agreementId }, sellerHeaders))
      expect(marked.status).toBe(200)
      expect(marked.data.maker_item).toEqual({ item_id: agreementId, title: "Kantha quilt", maker_partner_id: maker.id })
    })


    step("2. a buyer orders: JYT gets the order by itself, and holds it back until the seller's balance covers the courier", async () => {
      orderId = await buyerOrders(2)
      const heard = await untilHeard(orderId, (s) => s.ships_from_maker && s.state === "sent")
      expect(heard).toMatchObject({
        ships_from_maker: true,
        state: "sent",
        last_error: null,
        mixed: false,
        waiting_for_balance: true,
        balance_needed: 150,
      })
      expect(heard.orders).toHaveLength(1)
      expect(heard.orders[0]).toMatchObject({ status: "awaiting_funds", maker_paid_by: "partner", maker_partner_id: maker.id })
      makerOrderId = heard.orders[0].id

      // On JYT: the price is the agreement's (2 × 1,500), never the store's selling price.
      const svc: any = container().resolve(JYT_LINK_MODULE)
      const [row] = await svc.listLinkMakerOrders({ id: makerOrderId })
      expect(row).toMatchObject({ partner_id: seller.partnerId, reference_id: orderId, instance_audience: AUDIENCE })
      expect(Number(row.maker_pay)).toBe(3000)
      expect(row.ship_to).toMatchObject({ name: "Quilt Buyer", city: "Srinagar", state: "JK", pincode: "190002" })

      // The maker cannot see it yet; the seller's balance page says what is waiting.
      expect(await makerList()).toEqual([])
      const balance = await attempt(api().get("/partners/jyt-balance", sellerHeaders))
      expect(balance.data.balance).toMatchObject({ balance: 0, available: 0 })
      expect(balance.data.waiting).toEqual([expect.objectContaining({ reference_id: orderId, needs: 150, maker_paid_by: "partner" })])
    })

    step("3. money arrives on the seller's balance: the order goes to the maker, who is told once", async () => {
      const paid = await attempt(
        api().post(`/admin/partners/${seller.partnerId}/link-deposit`, { kind: "deposit", amount: 500, reason: "NEFT 26 Dec, scenario" }, admin)
      )
      expect(paid.status).toBe(201)
      expect(paid.data.released.map((o: any) => o.id)).toEqual([makerOrderId])

      const now = await checkNow(orderId)
      expect(now).toMatchObject({ waiting_for_balance: false, balance_needed: 0, pay_the_maker: true })
      expect(now.orders[0]).toMatchObject({ status: "released" })

      const list = await makerList()
      expect(list).toHaveLength(1)
      expect(list[0]).toMatchObject({
        source: "link",
        order_id: makerOrderId,
        status: "new",
        items: [{ title: "Kantha quilt", quantity: 2 }],
        ship_to: { city: "Srinagar", postal_code: "190002" },
        pay: { amount: 3000, paid_by: "seller", confirmed_at: null },
      })
      // The portal's Orders list (Type: Ship for sellers) is where the maker opens it from.
      const inOrders = await attempt(api().get("/partners/orders?kind=ship_for_sellers", maker.headers))
      expect(inOrders.status).toBe(200)
      expect(inOrders.data.orders).toEqual([
        expect.objectContaining({
          id: makerOrderId,
          order_kind: "dropship",
          link: `/orders/ship-for-sellers/${makerOrderId}`,
          title: expect.stringContaining("2 pieces"),
        }),
      ])
      const notes: any = container().resolve(Modules.NOTIFICATION)
      const told = (await notes.listNotifications({ receiver_id: maker.id })).filter((n: any) => n.resource_id === makerOrderId)
      // #3099 also emails the maker. The email names only the seller, city and PIN code, never the buyer (next line).
      expect(told.map((n: any) => n.channel).sort()).toEqual(["email", "feed", "push"])
      expect(JSON.stringify(told)).not.toMatch(/Quilt Buyer|Lal Chowk/)
    })

    step("4. the maker accepts and books the label: the courier is booked once and only its cost leaves the seller's balance", async () => {
      const accepted = await attempt(api().post(`/partners/dropship-shipments/${makerOrderId}/accept`, {}, maker.headers))
      expect(accepted.data.shipment).toMatchObject({ status: "accepted" })

      const booked = await attempt(
        api().post(`/partners/dropship-shipments/${makerOrderId}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers)
      )
      expect(booked.status).toBe(200)
      expect(booked.data.shipment).toMatchObject({ status: "label_booked", shipment: { carrier: "dtdc", awb: "D900555" } })
      expect(booked.data.shipment.pay.confirmed_at).toBeTruthy()
      expect(mockCarrier.createShipment).toHaveBeenCalledTimes(1)
      expect(mockCarrier.createShipment.mock.calls[0][0]).toMatchObject({
        payment_mode: "prepaid",
        from: { city: "Santiniketan", pincode: "731235" },
        to: { name: "Quilt Buyer", city: "Srinagar", pincode: "190002" },
      })

      const balance = await attempt(api().get("/partners/jyt-balance", sellerHeaders))
      expect(balance.data.balance).toMatchObject({ balance: 327.5, held: 0, available: 327.5 })
      expect(balance.data.entries.map((e: any) => [e.kind, e.amount])).toEqual([
        ["charge", -172.5],
        ["deposit", 500],
      ])
      expect(balance.data.waiting).toEqual([])
      const svc: any = container().resolve(JYT_LINK_MODULE)
      expect(await svc.listLinkShipments({ partner_id: seller.partnerId })).toHaveLength(0)
    })

    step("5. the instance's own job puts the maker's parcel on the buyer's order", async () => {
      expect(await fulfilments(orderId)).toHaveLength(0)
      expect(await sweepMakerOrders(container())).toMatchObject({ failed: 0 })
      const after = await makerShipping(orderId)
      expect(after).toMatchObject({ pay_the_maker: false, fulfilment_error: null })
      expect(after.orders[0]).toMatchObject({ status: "label_booked", carrier: "dtdc", awb: "D900555" })
      expect(after.orders[0].maker_paid_confirmed_at).toBeTruthy()

      const fs = await fulfilments(orderId)
      expect(fs).toHaveLength(1)
      expect(fs[0].labels.map((l: any) => l.tracking_number)).toEqual(["D900555"])
      expect(fs[0].shipped_at).toBeNull()
      // Running again makes no second fulfilment.
      await sweepMakerOrders(container())
      expect(await fulfilments(orderId)).toHaveLength(1)
    })

    step("6. picked up, then delivered: JYT hears it from the courier, the instance hears it from JYT", async () => {
      mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "D900555", current_status: "In Transit", events: [] })
      expect(await syncMakerOrderTracking(container())).toMatchObject({ advanced: 1 })
      await sweepMakerOrders(container())
      expect((await makerShipping(orderId)).orders[0]).toMatchObject({ status: "shipped" })
      let [f] = await fulfilments(orderId)
      expect(f.shipped_at).toBeTruthy()
      expect(f.delivered_at).toBeNull()

      mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "D900555", current_status: "Delivered", events: [] })
      await syncMakerOrderTracking(container())
      await sweepMakerOrders(container())
      expect((await makerShipping(orderId)).orders[0]).toMatchObject({ status: "delivered" })
      ;[f] = await fulfilments(orderId)
      expect(f.delivered_at).toBeTruthy()

      // A finished order is left alone from here on.
      const calls = mockCarrier.track.mock.calls.length
      await syncMakerOrderTracking(container())
      expect(mockCarrier.track.mock.calls.length).toBe(calls)
    })

    step("7. the money at the end: the seller paid the maker themselves, so JYT owes the maker nothing", async () => {
      const owed = await attempt(api().get(`/admin/payment-submissions/payable-dropship?partner_id=${maker.id}&include_paid=true`, admin))
      expect(owed.data).toMatchObject({ count: 1, total_payable: 0 })
      expect(owed.data.payable_dropship[0]).toMatchObject({ order_id: makerOrderId, amount: 3000, payable: 0, collected_by: "seller" })
      const staff = await attempt(api().get(`/admin/partners/${seller.partnerId}/link-maker-orders`, admin))
      expect(staff.data.orders).toEqual([
        expect.objectContaining({ id: makerOrderId, status: "delivered", charged_amount: 172.5, held_amount: 0, maker_name: maker.name }),
      ])
      // Delivered moved no more money.
      expect((await attempt(api().get("/partners/jyt-balance", sellerHeaders))).data.balance).toMatchObject({ balance: 327.5 })
    })

    step("8. JYT cannot be reached when a buyer orders: nothing is lost, the job sends it later, exactly once", async () => {
      linkDown()
      const second = await buyerOrders(1)
      const stuck = await untilHeard(second, (s) => s.ships_from_maker)
      expect(stuck).toMatchObject({ ships_from_maker: true, state: "pending", orders: [] })
      expect(stuck.last_error).toBeTruthy()
      const svc: any = container().resolve(JYT_LINK_MODULE)
      expect(await svc.listLinkMakerOrders({ reference_id: second })).toHaveLength(0)

      linkUp()
      await sweepMakerOrders(container())
      const sent = await makerShipping(second)
      // The balance left over from the first order already covers this one.
      expect(sent).toMatchObject({ state: "sent", last_error: null, waiting_for_balance: false })
      expect(sent.orders[0]).toMatchObject({ status: "released" })
      await sweepMakerOrders(container())
      await checkNow(second)
      expect(await svc.listLinkMakerOrders({ reference_id: second })).toHaveLength(1)

      // 9. The buyer cancels before the maker has booked anything: it leaves the maker's list and frees the money.
      const { cancelOrderWorkflow } = await import("@medusajs/medusa/core-flows")
      await cancelOrderWorkflow(container()).run({ input: { order_id: second } as any })
      const gone = await untilHeard(second, (s) => s.state === "canceled")
      expect(gone).toMatchObject({ state: "canceled" })
      expect(gone.orders[0]).toMatchObject({ status: "canceled" })
      expect((await makerList()).map((s) => s.order_id)).toEqual([makerOrderId])
      expect((await attempt(api().get("/partners/jyt-balance", sellerHeaders))).data.balance).toMatchObject({ balance: 327.5, held: 0 })
    })

    step("10. the seller takes the mark off: the next order is theirs to ship and JYT is not told", async () => {
      const cleared = await attempt(api().delete(`/partners/products/${seller.productId}/maker-item`, sellerHeaders))
      expect(cleared.data.maker_item).toBeNull()
      const third = await buyerOrders(1)
      await sweepMakerOrders(container())
      expect(await makerShipping(third)).toEqual({ ships_from_maker: false })
      const svc: any = container().resolve(JYT_LINK_MODULE)
      expect(await svc.listLinkMakerOrders({ reference_id: third })).toHaveLength(0)
    })

    it("from the agreement to the delivered parcel, and what goes wrong on the way", async () => {
      expect(steps).toHaveLength(9)
      for (const [name, run] of steps) {
        try {
          await run()
        } catch (e: any) {
          e.message = `[step ${name}]\n${e.message}`
          throw e
        }
      }
    })

    it("buyer payments JYT collected: the maker's share goes to the balance, the rest is paid on to the seller once", async () => {
      const svc: any = container().resolve(JYT_LINK_MODULE)
      const days = (n: number) => new Date(Date.now() - n * 86_400_000)
      const payment = (txnid: string, amount: number, extra: Record<string, unknown> = {}) =>
        svc.createLinkPayments({
          partner_id: seller.partnerId,
          instance_audience: AUDIENCE,
          txnid,
          reference: `payses_${txnid}`,
          amount,
          merchant: "jyt",
          mode: "test",
          status: "captured",
          verified_amount: amount,
          verified_at: days(8),
          ...extra,
        })
      await payment("tx_old", 5000)
      await payment("tx_new", 2000, { verified_at: days(1) })
      await payment("tx_refunded", 1000, { refunds: [{ amount: 1000, accepted: true }] })
      await payment("tx_own", 3000, { merchant: "partner" })
      await payment("tx_topup", 500, { metadata: { purpose: "deposit_topup" } })
      // 1,650 of tx_old already went to the seller's JYT balance for a maker order.
      await svc.createLinkDepositEntries({
        partner_id: seller.partnerId,
        kind: "deposit",
        amount: 1650,
        currency_code: "inr",
        source_ref: "link_payment:tx_old",
        reason: "Maker's share of buyer payment tx_old",
      })

      const read = async (q = "") => (await api().get(`/admin/partners/${seller.partnerId}/link-payments${q}`, admin)).data
      const first = await read()
      expect(first.payments.map((p: any) => [p.txnid, p.status, p.owed]).sort()).toEqual([
        ["tx_new", "hold", 1960],
        ["tx_old", "payable", 3250],
      ])
      expect(first.payments.find((p: any) => p.txnid === "tx_old")).toMatchObject({
        paid: 5000,
        moved_to_balance: 1650,
        gateway_fee: 100,
        share: 3250,
      })
      expect(first.totals).toMatchObject({ payable: 3250, on_hold: 1960, paid_on: 0 })
      expect((await read("?include_all=true")).payments.map((p: any) => p.txnid).sort()).toEqual(["tx_new", "tx_old", "tx_refunded"])

      const pay = (body: Record<string, unknown>) =>
        attempt(api().post(`/admin/partners/${seller.partnerId}/link-payments/payout`, body, admin))
      // One on hold in the batch: nothing at all is written.
      const mixedBatch = await pay({ txnids: ["tx_old", "tx_new"], reference: "UTR-1" })
      expect(mixedBatch.status).toBeGreaterThanOrEqual(400)
      expect((await read()).totals).toMatchObject({ payable: 3250, paid_on: 0 })
      expect((await pay({ txnids: ["tx_own"], reference: "UTR-1" })).status).toBe(404)
      expect((await pay({ txnids: ["tx_refunded"], reference: "UTR-1" })).status).toBeGreaterThanOrEqual(400)
      expect((await pay({ txnids: ["tx_old"] })).status).toBe(400)

      const paid = await pay({ txnids: ["tx_old"], reference: "UTR-1" })
      expect(paid.status).toBe(201)
      expect(paid.data.payout).toMatchObject({ reference: "UTR-1", amount: 3250, payments: [{ txnid: "tx_old", amount: 3250, gateway_fee: 100 }] })
      expect(paid.data.totals).toMatchObject({ payable: 0, on_hold: 1960, paid_on: 3250 })
      // The row itself says so (read back, not the response).
      const [row] = await svc.listLinkPayments({ txnid: "tx_old" })
      expect(Number(row.seller_paid_amount)).toBe(3250)
      expect(row.seller_payout_ref).toBe("UTR-1")
      // Never twice.
      expect((await pay({ txnids: ["tx_old"], reference: "UTR-2" })).status).toBeGreaterThanOrEqual(400)
      expect((await svc.listLinkPayments({ txnid: "tx_old" }))[0].seller_payout_ref).toBe("UTR-1")

      // Staff may pay inside the refund window, only by saying so.
      const early = await pay({ txnids: ["tx_new"], reference: "UTR-3", include_on_hold: true })
      expect(early.status).toBe(201)
      expect(early.data.totals).toMatchObject({ payable: 0, on_hold: 0, paid_on: 5210 })
      // Refunded to the buyer after it was paid on: the seller owes it back.
      await svc.updateLinkPayments({ id: (await svc.listLinkPayments({ txnid: "tx_new" }))[0].id, refunds: [{ amount: 500, accepted: true }] })
      const after = await read()
      expect(after.totals).toMatchObject({ overpaid: 500 })
      expect(after.payments.map((p: any) => [p.txnid, p.overpaid])).toEqual([["tx_new", 500]])

      // A sale JYT brought to the store also pays commission (15%), once staff say so.
      await payment("tx_brought", 2000)
      const mark = (body: Record<string, unknown>) =>
        attempt(api().post(`/admin/partners/${seller.partnerId}/link-payments/mark`, body, admin))
      const brought = async () => (await read()).payments.find((p: any) => p.txnid === "tx_brought")
      expect(await brought()).toMatchObject({ jyt_brought: false, gateway_fee: 40, commission: 0, owed: 1960 })
      // One already paid on in the batch: nothing is marked.
      expect((await mark({ txnids: ["tx_brought", "tx_old"], jyt_brought: true })).status).toBeGreaterThanOrEqual(400)
      expect(await brought()).toMatchObject({ jyt_brought: false, owed: 1960 })
      const marked = await mark({ txnids: ["tx_brought"], jyt_brought: true })
      expect(marked.status).toBe(200)
      expect(marked.data.commission_bps).toBe(1500)
      expect(await brought()).toMatchObject({ jyt_brought: true, gateway_fee: 40, commission: 300, owed: 1660 })
      expect((await mark({ txnids: ["tx_brought"], jyt_brought: false })).status).toBe(200)
      expect(await brought()).toMatchObject({ commission: 0, owed: 1960 })
      await mark({ txnids: ["tx_brought"], jyt_brought: true })
      const paidBrought = await pay({ txnids: ["tx_brought"], reference: "UTR-4" })
      expect(paidBrought.data.payout).toMatchObject({ amount: 1660, payments: [{ txnid: "tx_brought", gateway_fee: 40, commission: 300 }] })
      const [broughtRow] = await svc.listLinkPayments({ txnid: "tx_brought" })
      expect(Number(broughtRow.seller_commission_amount)).toBe(300)
      // Paid on: the mark can no longer change.
      expect((await mark({ txnids: ["tx_brought"], jyt_brought: false })).status).toBeGreaterThanOrEqual(400)
    })

    it("a sale that arrives with a JYT referral code marks itself as brought by JYT; a made-up or revoked code marks nothing", async () => {
      const svc: any = container().resolve(JYT_LINK_MODULE)
      const refs = async () => (await api().get(`/admin/partners/${seller.partnerId}/link-referrals`, admin)).data.referrals as any[]
      const owed = async () => (await api().get(`/admin/partners/${seller.partnerId}/link-payments`, admin)).data
      const made = await attempt(api().post(`/admin/partners/${seller.partnerId}/link-referrals`, { label: "Diwali campaign" }, admin))
      expect(made.status).toBe(200)
      const code = made.data.referral.code as string
      expect(code).toMatch(/^jyt-[a-z0-9]{10}$/)
      expect(made.data.referral.query).toBe(`?ref=${code}`)
      expect((await attempt(api().post(`/admin/partners/${seller.partnerId}/link-referrals`, {}, admin))).status).toBe(400)

      const payment = (txnid: string, amount: number, extra: Record<string, unknown> = {}) =>
        svc.createLinkPayments({
          partner_id: seller.partnerId,
          instance_audience: AUDIENCE,
          txnid,
          reference: `payses_${txnid}`,
          amount,
          merchant: "jyt",
          mode: "test",
          status: "captured",
          verified_amount: amount,
          verified_at: new Date(Date.now() - 8 * 86_400_000),
          ...extra,
        })
      await payment("tx_ref", 2000)
      await payment("tx_fake", 2000)
      await payment("tx_topup2", 500, { metadata: { purpose: "deposit_topup" } })
      // What the store's server holds for a paid order: the cart's `ref`, and the PayU payment.
      const paidOrder = (id: string, ref: string, txnid: string) => ({
        id,
        metadata: { ref },
        payment_collections: [{ payments: [{ provider_id: "pp_jyt-link-payu_jyt-link-payu", data: { txnid } }] }],
      })
      const one = async (txnid: string) => (await owed()).payments.find((p: any) => p.txnid === txnid)

      // A ref the buyer made up, and the seller's own ref: nothing is marked.
      expect(await reportOrderReferral(container(), paidOrder("order_f", "jyt-notarealcode", "tx_fake"))).toMatchObject({ jyt_brought: false, marked: [] })
      expect(await reportOrderReferral(container(), paidOrder("order_f", "insta-bio", "tx_fake"))).toBeNull()
      expect(await one("tx_fake")).toMatchObject({ jyt_brought: false, commission: 0, owed: 1960 })

      // The real code (typed in capitals): the sale is marked, with no staff step. 2% + 15% of 2,000.
      const claimed = await reportOrderReferral(container(), paidOrder("order_r", code.toUpperCase(), "tx_ref"))
      expect(claimed).toMatchObject({ jyt_brought: true, marked: ["tx_ref"] })
      expect(await one("tx_ref")).toMatchObject({ jyt_brought: true, jyt_ref: code, gateway_fee: 40, commission: 300, owed: 1660 })
      expect((await svc.listLinkPayments({ txnid: "tx_ref" }))[0]).toMatchObject({ jyt_brought: true, jyt_ref: code })
      expect((await refs())[0]).toMatchObject({ code, label: "Diwali campaign", active: true, sales: 1 })
      // A balance top-up is not a sale, even with the code.
      await reportOrderReferral(container(), paidOrder("order_t", code, "tx_topup2"))
      expect((await svc.listLinkPayments({ txnid: "tx_topup2" }))[0].jyt_brought).toBe(false)

      // Staff take the mark back: a repeat report does not put it on again.
      await api().post(`/admin/partners/${seller.partnerId}/link-payments/mark`, { txnids: ["tx_ref"], jyt_brought: false }, admin)
      expect(await reportOrderReferral(container(), paidOrder("order_r", code, "tx_ref"))).toMatchObject({ marked: [] })
      expect(await one("tx_ref")).toMatchObject({ jyt_brought: false, owed: 1960 })

      // Another seller's server cannot use this seller's payments: the link token names the partner.
      const direct = await linkRequest("/link/referrals/claim", { body: { ref: code, txnids: ["tx_does_not_exist"] } })
      expect(direct).toMatchObject({ jyt_brought: true, marked: [] })

      // ── Cash on delivery: the maker order is marked when the store sends it ──
      const item = await attempt(
        api().post(
          `/admin/partners/${seller.partnerId}/link-maker-items`,
          { maker_partner_id: maker.id, title: "Kantha quilt", unit_price: 1500, weight_grams: 1800, from_location_id: workshopId },
          admin
        )
      )
      await api().post(`/partners/products/${seller.productId}/maker-item`, { item_id: item.data.agreement.id }, sellerHeaders)
      await api().post(`/admin/partners/${seller.partnerId}/link-deposit`, { kind: "deposit", amount: 1000, reason: "NEFT, referral scenario" }, admin)
      const orderId = await buyerOrders(1)
      const lmo = (await untilHeard(orderId, (s) => s.ships_from_maker && s.state === "sent")).orders[0].id as string
      expect((await svc.listLinkMakerOrders({ id: lmo }))[0].cod_jyt_brought).toBe(false)
      // The storefront stamps both at checkout; the test cart cannot.
      const orderModule: any = container().resolve(Modules.ORDER)
      const placed = await orderModule.retrieveOrder(orderId, { select: ["id", "metadata"] })
      await orderModule.updateOrders([{ id: orderId, metadata: { ...(placed.metadata || {}), payment_mode: "cod", ref: code } }])

      // ── JYT could not be reached when the order was placed: the job tells it later ──
      const answer = async () => (await orderModule.retrieveOrder(orderId, { select: ["id", "metadata"] })).metadata?.jyt_referral
      linkDown()
      expect(await sweepOrderReferrals(container())).toEqual({ checked: 1, reported: 0 })
      expect(await answer()).toBeUndefined()
      linkUp()
      expect(await sweepOrderReferrals(container())).toEqual({ checked: 1, reported: 1 })
      expect(await answer()).toMatchObject({ jyt_brought: true, code })
      // Heard once: not asked again. The rest of the order's metadata is untouched.
      expect(await sweepOrderReferrals(container())).toEqual({ checked: 0, reported: 0 })
      expect((await orderModule.retrieveOrder(orderId, { select: ["id", "metadata"] })).metadata).toMatchObject({ payment_mode: "cod", ref: code })

      await sendMakerOrder(container(), orderId)
      expect((await svc.listLinkMakerOrders({ id: lmo }))[0]).toMatchObject({ cod_jyt_brought: true, cod_jyt_ref: code })
      expect((await refs())[0].sales).toBe(2)

      // ── Revoked: the link still opens the store, but marks no new sale ──────
      const revoked = await attempt(api().post(`/admin/partners/${seller.partnerId}/link-referrals/${code}/revoke`, {}, admin))
      expect(revoked.status).toBe(200)
      expect(revoked.data.referral.active).toBe(false)
      await payment("tx_late", 1000)
      expect(await reportOrderReferral(container(), paidOrder("order_l", code, "tx_late"))).toMatchObject({ jyt_brought: false, marked: [] })
      expect((await svc.listLinkPayments({ txnid: "tx_late" }))[0].jyt_brought).toBe(false)
      expect((await attempt(api().post(`/admin/partners/${seller.partnerId}/link-referrals/jyt-nosuchcode/revoke`, {}, admin))).status).toBe(404)
    })

    it("cash on delivery: the parcel collects it, JYT pays it on after delivery; an order going abroad is refused", async () => {
      const svc: any = container().resolve(JYT_LINK_MODULE)
      const hubRow = async (id: string) => (await svc.listLinkMakerOrders({ id }))[0]
      const owed = async () => (await api().get(`/admin/partners/${seller.partnerId}/link-payments`, admin)).data
      const made = await attempt(
        api().post(
          `/admin/partners/${seller.partnerId}/link-maker-items`,
          { maker_partner_id: maker.id, title: "Kantha quilt", unit_price: 1500, weight_grams: 1800, from_location_id: workshopId },
          admin
        )
      )
      agreementId = made.data.agreement.id
      await api().post(`/partners/products/${seller.productId}/maker-item`, { item_id: agreementId }, sellerHeaders)
      await api().post(`/admin/partners/${seller.partnerId}/link-deposit`, { kind: "deposit", amount: 1000, reason: "NEFT, COD scenario" }, admin)

      // ── Abroad: not open yet. Refused in words, nothing written on JYT. ─────
      const abroad = await linkRequest("/link/maker-orders", {
        body: {
          reference_id: "order_abroad",
          to: { name: "Far Buyer", phone: "+14155550100", address_1: "1 Market St", city: "San Francisco", state: "CA", pincode: "94105", country: "us" },
          lines: [{ item_id: agreementId, quantity: 1 }],
        },
      }).then(
        () => null,
        (e: any) => e
      )
      expect(abroad?.status).toBeGreaterThanOrEqual(400)
      expect(String(abroad?.message)).toMatch(/outside India is not open yet/)
      expect(await svc.listLinkMakerOrders({ reference_id: "order_abroad" })).toEqual([])

      // ── Cash on delivery ────────────────────────────────────────────────────
      const orderId = await buyerOrders(1)
      const lmo = (await untilHeard(orderId, (s) => s.ships_from_maker && s.state === "sent")).orders[0].id as string
      // The storefront stamps this at checkout; the test cart cannot, so it is
      // stamped here and the order sent again, as the instance's retry would.
      const orderModule: any = container().resolve(Modules.ORDER)
      const placed = await orderModule.retrieveOrder(orderId, { select: ["id", "metadata"] })
      await orderModule.updateOrders([{ id: orderId, metadata: { ...(placed.metadata || {}), payment_mode: "cod" } }])
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const total = Number((await query.graph({ entity: "order", fields: ["id", "total"], filters: { id: orderId } })).data[0].total)
      expect(total).toBeGreaterThan(0)
      await sendMakerOrder(container(), orderId)
      expect(Number((await hubRow(lmo)).cod_amount)).toBe(total)

      // The maker sees it is a cash parcel, and the label is booked as one.
      const mine = (await makerList()).find((r) => r.order_id === lmo || r.id === lmo)
      expect(mine).toMatchObject({ cod_amount: total })
      await api().post(`/partners/dropship-shipments/${lmo}/accept`, {}, maker.headers)
      mockCarrier.createShipment.mockClear()
      const booked = await attempt(api().post(`/partners/dropship-shipments/${lmo}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers))
      expect(booked.status).toBe(200)
      expect(mockCarrier.createShipment).toHaveBeenCalledTimes(1)
      expect(mockCarrier.createShipment.mock.calls[0][0]).toMatchObject({ payment_mode: "cod", cod_amount: total })

      // Not delivered: no cash was collected, nothing is owed.
      expect((await owed()).payments).toEqual([])
      mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "x", current_status: "Delivered", events: [] })
      await syncMakerOrderTracking(container())
      expect((await hubRow(lmo)).status).toBe("delivered")
      const held = await owed()
      expect(held.payments).toEqual([expect.objectContaining({ kind: "cod", txnid: lmo, paid: total, gateway_fee: 0, owed: total, status: "hold" })])
      const pay = (body: Record<string, unknown>) =>
        attempt(api().post(`/admin/partners/${seller.partnerId}/link-payments/payout`, body, admin))
      expect((await pay({ txnids: [lmo], reference: "UTR-COD" })).status).toBeGreaterThanOrEqual(400)

      // A week after delivery it is payable, once.
      await svc.updateLinkMakerOrders({ id: lmo, delivered_at: new Date(Date.now() - 8 * 86_400_000) })
      expect((await owed()).totals).toMatchObject({ payable: total, on_hold: 0 })
      const paid = await pay({ txnids: [lmo], reference: "UTR-COD" })
      expect(paid.status).toBe(201)
      expect(paid.data.payout).toMatchObject({ amount: total, payments: [{ kind: "cod", txnid: lmo, amount: total, gateway_fee: 0 }] })
      const row = await hubRow(lmo)
      expect(Number(row.cod_paid_on_amount)).toBe(total)
      expect(row.cod_payout_ref).toBe("UTR-COD")
      expect((await pay({ txnids: [lmo], reference: "UTR-COD-2" })).status).toBeGreaterThanOrEqual(400)
      expect((await owed()).totals).toMatchObject({ payable: 0, paid_on: total })
    })

    it("the seller buys stock from the maker: sent to the seller, shipped like any maker order, cancellable until a label", async () => {
      const made = await attempt(
        api().post(
          `/admin/partners/${seller.partnerId}/link-maker-items`,
          { maker_partner_id: maker.id, title: "Kantha quilt", unit_price: 1500, weight_grams: 1800, from_location_id: workshopId },
          admin
        )
      )
      agreementId = made.data.agreement.id
      const to = { name: "Sila Studio", phone: "+919000000002", address_1: "9 Mall Road", city: "Shimla", state: "HP", pincode: "171001" }
      const stock = async () => (await api().get("/partners/maker-stock-orders", sellerHeaders)).data
      const buy = (body: Record<string, unknown>) => attempt(api().post("/partners/maker-stock-orders", body, sellerHeaders))
      expect((await stock()).items.map((i: any) => [i.id, i.unit_price])).toEqual([[agreementId, 1500]])
      expect((await stock()).stock_orders).toEqual([])

      // No balance: it waits, the maker is not told.
      expect((await buy({ item_id: agreementId, quantity: 0, to })).status).toBe(400)
      expect((await buy({ item_id: agreementId, quantity: 4, to, unit_price: 1 })).status).toBe(400)
      const first = await buy({ item_id: agreementId, quantity: 4, to, reference: "restock-1" })
      expect(first.status).toBe(201)
      expect(first.data.stock_order).toMatchObject({ purpose: "stock", status: "awaiting_funds", maker_pay: 6000, maker_paid_by: "partner" })
      expect(await makerList()).toEqual([])
      // The same purchase sent again is the same order.
      const again = await buy({ item_id: agreementId, quantity: 4, to, reference: "restock-1" })
      expect(again.data.stock_order.id).toBe(first.data.stock_order.id)
      expect((await stock()).stock_orders).toHaveLength(1)

      // Money arrives: the maker sees it, addressed to the seller.
      await api().post(`/admin/partners/${seller.partnerId}/link-deposit`, { kind: "deposit", amount: 1000, reason: "NEFT, stock" }, admin)
      const id = first.data.stock_order.id as string
      const seen = (await makerList()).find((r) => r.order_id === id || r.id === id)
      expect(seen).toMatchObject({ purpose: "stock", ship_to: expect.objectContaining({ city: "Shimla" }) })

      // Another seller cannot cancel it; a second one can be taken back before a label.
      const second = await buy({ item_id: agreementId, quantity: 1, to })
      const takenBack = await attempt(api().post(`/partners/maker-stock-orders/${second.data.stock_order.id}/cancel`, {}, sellerHeaders))
      expect(takenBack.status).toBe(200)
      expect(takenBack.data.stock_order).toMatchObject({ status: "canceled", canceled: true })
      expect((await attempt(api().post(`/partners/maker-stock-orders/${id}/cancel`, {}, maker.headers))).status).toBe(404)

      // The maker ships it; after the label it can no longer be taken back.
      await api().post(`/partners/dropship-shipments/${id}/accept`, {}, maker.headers)
      const booked = await attempt(api().post(`/partners/dropship-shipments/${id}/label`, { carrier: "dtdc", weight_grams: 6000 }, maker.headers))
      expect(booked.status).toBe(200)
      expect(mockCarrier.createShipment.mock.calls.at(-1)[0]).toMatchObject({ payment_mode: "prepaid", to: expect.objectContaining({ city: "Shimla" }) })
      const late = await attempt(api().post(`/partners/maker-stock-orders/${id}/cancel`, {}, sellerHeaders))
      expect(late.data.stock_order).toMatchObject({ status: "label_booked", canceled: false })
      expect((await stock()).stock_orders.map((o: any) => o.status).sort()).toEqual(["canceled", "label_booked"])

      // ── It arrives: the seller's server adds the pieces to the product, once ──
      const products: any = container().resolve(Modules.PRODUCT)
      const inventory: any = container().resolve(Modules.INVENTORY)
      const link: any = container().resolve(ContainerRegistrationKeys.LINK)
      const [quilt] = await products.createProducts([
        {
          title: "Kantha quilt (stocked)",
          status: "published",
          metadata: { jyt_maker_item_id: agreementId },
          options: [{ title: "Size", values: ["One"] }],
          variants: [{ title: "One", sku: `KQ-${seller.unique}`, manage_inventory: true, options: { Size: "One" } }],
        },
      ])
      const [stockItem] = await inventory.createInventoryItems([{ sku: `KQ-${seller.unique}` }])
      await inventory.createInventoryLevels([{ inventory_item_id: stockItem.id, location_id: seller.locationId, stocked_quantity: 2 }])
      await link.create({ [Modules.PRODUCT]: { variant_id: quilt.variants[0].id }, [Modules.INVENTORY]: { inventory_item_id: stockItem.id } })
      const onHand = async () =>
        Number((await inventory.listInventoryLevels({ inventory_item_id: stockItem.id, location_id: seller.locationId }))[0].stocked_quantity)

      // Still on the road: nothing to take in.
      expect(await receiveMakerStock(container())).toEqual({ received: 0, added: 0 })
      expect(await onHand()).toBe(2)
      mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "x", current_status: "Delivered", events: [] })
      await syncMakerOrderTracking(container())
      expect(await receiveMakerStock(container())).toEqual({ received: 1, added: 1 })
      expect(await onHand()).toBe(6)
      // The job runs every 10 minutes: the same pieces are never added again.
      expect(await receiveMakerStock(container())).toEqual({ received: 0, added: 0 })
      expect(await onHand()).toBe(6)
      expect((await linkRequest("/link/stock-orders/received", { body: { id } })) as any).toMatchObject({ claimed: false })
      const arrived = (await stock()).stock_orders.find((o: any) => o.id === id)
      expect(arrived).toMatchObject({ status: "delivered", stock_added: true, stock_note: null })
      expect(arrived.stock_received_at).toBeTruthy()
      // A buyer's order is not stock: it cannot be taken in.
      const notStock = await linkRequest("/link/stock-orders/received", { body: { id: "lmo_nope" } }).then(() => null, (e: any) => e)
      expect(notStock?.status).toBe(404)
    })

    it("when it does not go to plan: the maker declines or stays silent, a label is cancelled, parcels come back, a mixed order", async () => {
      const staffAct = (id: string, body: Record<string, unknown>) =>
        attempt(api().post(`/admin/partners/${seller.partnerId}/link-maker-orders/${id}/act`, body, admin))
      const staffList = async (query = "") =>
        (await api().get(`/admin/partners/${seller.partnerId}/link-maker-orders${query}`, admin)).data.orders as any[]
      const money = async () => (await api().get("/partners/jyt-balance", sellerHeaders)).data.balance
      const sent = async (id: string) => (await untilHeard(id, (s) => s.ships_from_maker && s.state === "sent")).orders[0].id as string
      const track = async (status: string) => {
        mockCarrier.track.mockResolvedValue({ carrier: "dtdc", awb: "x", current_status: status, events: [] })
        await syncMakerOrderTracking(container())
      }
      const svc: any = container().resolve(JYT_LINK_MODULE)
      const hubRow = async (id: string) => (await svc.listLinkMakerOrders({ id }))[0]

      const made = await attempt(
        api().post(
          `/admin/partners/${seller.partnerId}/link-maker-items`,
          { maker_partner_id: maker.id, title: "Kantha quilt", unit_price: 1500, weight_grams: 1800, from_location_id: workshopId },
          admin
        )
      )
      agreementId = made.data.agreement.id
      await api().post(`/partners/products/${seller.productId}/maker-item`, { item_id: agreementId }, sellerHeaders)
      await api().post(`/admin/partners/${seller.partnerId}/link-deposit`, { kind: "deposit", amount: 1000, reason: "NEFT, scenario 2" }, admin)

      // ── A. The maker says no ────────────────────────────────────────────────
      const orderA = await buyerOrders(1)
      const lmoA = await sent(orderA)
      expect((await attempt(api().post(`/partners/dropship-shipments/${lmoA}/decline`, { reason: "" }, maker.headers))).status).toBe(400)
      const declined = await attempt(api().post(`/partners/dropship-shipments/${lmoA}/decline`, { reason: "Out of indigo this month" }, maker.headers))
      expect(declined.status).toBe(200)
      expect(await makerList()).toEqual([])
      expect(await money()).toMatchObject({ balance: 1000, held: 0 })
      const toldA = await checkNow(orderA)
      expect(toldA.declined).toEqual([{ id: lmoA, reason: "Out of indigo this month" }])
      expect(toldA.orders[0]).toMatchObject({ status: "canceled" })
      // A declined order is closed: the maker cannot take it back up.
      expect((await attempt(api().post(`/partners/dropship-shipments/${lmoA}/accept`, {}, maker.headers))).status).toBe(404)

      // ── B. The maker stays silent: staff accept and book the label for them ──
      const orderB = await buyerOrders(1)
      const lmoB = await sent(orderB)
      expect(await staffList("?attention=true")).toEqual([])
      // A day later it shows up for staff to look at.
      await svc.updateLinkMakerOrders({ id: lmoB, released_at: new Date(Date.now() - 26 * 3_600_000) })
      expect((await staffList("?attention=true")).map((o) => [o.id, o.attention])).toEqual([[lmoB, "maker_silent"]])
      // The maker is reminded once, however often the hourly job runs.
      const reminders = async () =>
        ((await api().get("/partners/notifications?limit=100", maker.headers)).data.notifications as any[]).filter(
          (n) => n.trigger_type === "dropship.order_reminder" && n.resource_id === lmoB && /^Still waiting/.test(n.data?.title)
        )
      expect(await reminders()).toHaveLength(0)
      expect(await remindSilentMakers(container())).toEqual([lmoB])
      await remindSilentMakers(container())
      expect(await reminders()).toHaveLength(1)
      const accepted = await staffAct(lmoB, { action: "accept" })
      expect(accepted.status).toBe(200)
      expect(accepted.data.order).toMatchObject({ status: "accepted", attention: null })
      expect(accepted.data.order.staff_actions).toEqual([expect.objectContaining({ action: "accept" })])
      expect((await staffAct(lmoB, { action: "book_label", carrier: "dtdc" })).status).toBe(400)
      const bookedB = await staffAct(lmoB, { action: "book_label", carrier: "dtdc", weight_grams: 1800 })
      expect(bookedB.status).toBe(200)
      expect(bookedB.data.order).toMatchObject({ status: "label_booked", awb: "D900555", charged_amount: 172.5 })
      expect(bookedB.data.order.staff_actions.map((a: any) => a.action)).toEqual(["accept", "book_label"])
      expect(await money()).toMatchObject({ balance: 827.5, held: 0 })
      // The courier re-weighed it: staff take the difference, then a credit note gives it back.
      expect((await staffAct(lmoB, { action: "adjust_courier", amount: 20 })).status).toBe(400)
      const more = await staffAct(lmoB, { action: "adjust_courier", amount: 20, note: "DTDC re-weighed to 2.1 kg" })
      expect(more.status).toBe(200)
      expect(more.data.order).toMatchObject({ charged_amount: 192.5 })
      expect(await money()).toMatchObject({ balance: 807.5 })
      expect((await staffAct(lmoB, { action: "adjust_courier", amount: -500, note: "too much" })).status).toBeGreaterThanOrEqual(400)
      await staffAct(lmoB, { action: "adjust_courier", amount: -20, note: "DTDC credit note" })
      expect(await money()).toMatchObject({ balance: 827.5, held: 0 })
      await sweepMakerOrders(container())
      expect((await fulfilments(orderB))[0].labels.map((l: any) => l.tracking_number)).toEqual(["D900555"])

      // ── C. The maker cancels that label and books another ───────────────────
      const one = async (id: string) => (await api().get(`/partners/dropship-shipments/${id}`, maker.headers)).data.shipment
      expect(await one(lmoB)).toMatchObject({ can_cancel_label: true, can_decline: false })
      const cancelled = await attempt(api().delete(`/partners/dropship-shipments/${lmoB}/label`, maker.headers))
      expect(cancelled.status).toBe(200)
      expect(cancelled.data.shipment).toMatchObject({ status: "accepted", can_book: true, shipment: null })
      expect(mockCarrier.cancelShipment).toHaveBeenCalledTimes(1)
      expect(mockCarrier.cancelShipment.mock.calls[0][0]).toMatchObject({ awb: "D900555" })
      // The charge is back, and set aside again for the next label.
      expect(await money()).toMatchObject({ balance: 1000, held: 172.5, available: 827.5 })

      mockCarrier.createShipment.mockResolvedValueOnce({
        awb: "D900556",
        tracking_url: "https://track.test/D900556",
        label_url: "https://label.test/D900556.pdf",
        provider_refs: { courier_rate: 160 },
      })
      const rebooked = await attempt(api().post(`/partners/dropship-shipments/${lmoB}/label`, { carrier: "dtdc", weight_grams: 1600 }, maker.headers))
      expect(rebooked.data.shipment).toMatchObject({ status: "label_booked", shipment: { awb: "D900556" } })
      expect(await money()).toMatchObject({ balance: 840, held: 0 })

      // The courier will not cancel this one: the label and the books stay as they are.
      mockCarrier.cancelShipment.mockResolvedValueOnce({ success: false })
      const refused = await attempt(api().delete(`/partners/dropship-shipments/${lmoB}/label`, maker.headers))
      expect(refused.status).toBeGreaterThanOrEqual(400)
      expect(await hubRow(lmoB)).toMatchObject({ status: "label_booked", awb: "D900556" })
      expect(await money()).toMatchObject({ balance: 840, held: 0 })

      // The buyer's order follows the new waybill, on the same fulfilment.
      await sweepMakerOrders(container())
      const fsB = await fulfilments(orderB)
      expect(fsB).toHaveLength(1)
      expect((await makerShipping(orderB)).fulfilment_error).toBeNull()
      expect(fsB[0].data).toMatchObject({ waybill: "D900556" })

      // ── D. The courier brings it back (RTO); staff settle what that costs ───
      await track("In Transit")
      expect(await hubRow(lmoB)).toMatchObject({ status: "shipped" })
      await track("RTO In Transit")
      const back = await hubRow(lmoB)
      expect(back).toMatchObject({ status: "returned", return_kind: "rto" })
      expect(await money()).toMatchObject({ balance: 840 })
      expect((await staffList("?attention=true")).map((o) => [o.id, o.attention])).toEqual([[lmoB, "return_open"]])
      expect(await one(lmoB)).toMatchObject({ returned: { kind: "rto", settled: false } })
      await sweepMakerOrders(container())
      expect((await checkNow(orderB)).returned).toEqual([{ id: lmoB, kind: "rto" }])
      // The seller paid this maker themselves: that pay is not JYT's to give back.
      const notOurs = await staffAct(lmoB, { action: "settle_return", return_courier: 140, refund_maker_pay: true })
      expect(notOurs.status).toBeGreaterThanOrEqual(400)
      expect(await money()).toMatchObject({ balance: 840 })
      const settled = await staffAct(lmoB, { action: "settle_return", return_courier: 140, note: "DTDC RTO charge" })
      expect(settled.status).toBe(200)
      expect(settled.data.order).toMatchObject({ status: "returned", return_charge: 140, attention: null })
      expect(await money()).toMatchObject({ balance: 700 })
      expect((await staffAct(lmoB, { action: "settle_return", return_courier: 140 })).status).toBeGreaterThanOrEqual(400)
      expect(await money()).toMatchObject({ balance: 700 })

      // ── E. A mixed order: the maker ships one line, the seller the other ────
      const own = await api().post(
        "/partners/products",
        {
          store_id: seller.storeId,
          product: {
            title: `Own stole ${seller.unique}`,
            handle: `own-stole-${seller.unique}`,
            status: "published",
            weight: 200,
            options: [{ title: "Size", values: ["One"] }],
            variants: [
              {
                title: "One",
                sku: `OWN-${seller.unique}`,
                options: { Size: "One" },
                manage_inventory: false,
                weight: 200,
                prices: [{ amount: 900, currency_code: seller.currencyCode }],
              },
            ],
          },
        },
        sellerHeaders
      )
      const ownProduct = own.data.product
      const link: any = container().resolve(ContainerRegistrationKeys.LINK)
      await link
        .create({ [Modules.PRODUCT]: { product_id: ownProduct.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: seller.salesChannelId } })
        .catch(() => undefined)
      const orderE = await buyerOrders([
        { variant_id: seller.variantA.id, quantity: 1 },
        { variant_id: ownProduct.variants[0].id, quantity: 2 },
      ])
      const heardE = await untilHeard(orderE, (s) => s.ships_from_maker && s.state === "sent")
      expect(heardE).toMatchObject({ mixed: true })
      const lmoE = heardE.orders[0].id
      // JYT got the maker's line only.
      expect((await hubRow(lmoE)).lines.map((l: any) => [l.item_id, l.quantity])).toEqual([[agreementId, 1]])
      mockCarrier.createShipment.mockResolvedValueOnce({
        awb: "D900557",
        tracking_url: "https://track.test/D900557",
        label_url: "https://label.test/D900557.pdf",
        provider_refs: { courier_rate: 150 },
      })
      await api().post(`/partners/dropship-shipments/${lmoE}/accept`, {}, maker.headers)
      await api().post(`/partners/dropship-shipments/${lmoE}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers)
      await sweepMakerOrders(container())
      expect((await makerShipping(orderE)).fulfilment_error).toBeNull()
      const query: any = container().resolve(ContainerRegistrationKeys.QUERY)
      const { data: [orderERow] } = await query.graph({ entity: "order", fields: ["id", "items.id", "items.product_id"], filters: { id: orderE } })
      const makerLine = orderERow.items.find((i: any) => i.product_id === seller.productId).id
      let fsE = await fulfilments(orderE)
      // One parcel, holding the maker's line only. The seller's stole is still theirs to ship.
      expect(fsE).toHaveLength(1)
      expect(fsE[0].items.map((i: any) => [i.line_item_id, Number(i.quantity)])).toEqual([[makerLine, 1]])
      expect(fsE[0].labels.map((l: any) => l.tracking_number)).toEqual(["D900557"])
      await sweepMakerOrders(container())
      expect(await fulfilments(orderE)).toHaveLength(1)

      // ── F. Delivered, then the buyer returns it: the seller's server tells JYT
      const early = await attempt(api().post(`/partners/orders/${orderA}/maker-shipping/return`, { reason: "x" }, sellerHeaders))
      expect(early.status).toBeGreaterThanOrEqual(400)
      await track("Delivered")
      await sweepMakerOrders(container())
      fsE = await fulfilments(orderE)
      expect(fsE[0].delivered_at).toBeTruthy()
      const returned = await attempt(api().post(`/partners/orders/${orderE}/maker-shipping/return`, { reason: "Wrong colour" }, sellerHeaders))
      expect(returned.status).toBe(200)
      expect(returned.data.maker_shipping.returned).toEqual([{ id: lmoE, kind: "buyer_return" }])
      expect(await hubRow(lmoE)).toMatchObject({ status: "returned", return_kind: "buyer_return", return_reason: "Wrong colour" })
      // Said twice, nothing changes.
      expect((await attempt(api().post(`/partners/orders/${orderE}/maker-shipping/return`, {}, sellerHeaders))).status).toBe(200)

      // ── G. JYT pays the maker: a returned parcel is not paid out until settled
      await api().post(`/admin/partners/${seller.partnerId}/link-maker-items/${agreementId}`, { paid_by: "jyt" }, admin)
      await api().post(`/admin/partners/${seller.partnerId}/link-deposit`, { kind: "deposit", amount: 2000, reason: "NEFT, for JYT-paid order" }, admin)
      const before = (await money()).balance
      const orderG = await buyerOrders(1)
      const lmoG = await sent(orderG)
      mockCarrier.createShipment.mockResolvedValueOnce({
        awb: "D900558",
        tracking_url: "https://track.test/D900558",
        label_url: "https://label.test/D900558.pdf",
        provider_refs: { courier_rate: 150 },
      })
      await api().post(`/partners/dropship-shipments/${lmoG}/accept`, {}, maker.headers)
      await api().post(`/partners/dropship-shipments/${lmoG}/label`, { carrier: "dtdc", weight_grams: 1800 }, maker.headers)
      expect((await money()).balance).toBe(before - 1650)
      const payable = async () =>
        (await api().get(`/admin/payment-submissions/payable-dropship?partner_id=${maker.id}&include_paid=true`, admin)).data
          .payable_dropship.find((r: any) => r.order_id === lmoG)
      await svc.updateLinkMakerOrders({ id: lmoE, status: "delivered" }) // keep the tracking job on G only
      await track("In Transit")
      expect(await payable()).toMatchObject({ amount: 1500, payable: 1500, collected_by: "jyt" })
      await track("RTO In Transit")
      expect(await payable()).toMatchObject({ payable: 0, hold: "return_open" })
      const paidAnyway = await attempt(
        api().post("/admin/payment-submissions", { partner_id: maker.id, dropship_lines: [{ order_id: lmoG }] }, admin)
      )
      expect(paidAnyway.status).toBeGreaterThanOrEqual(400)
      const gaveBack = await staffAct(lmoG, { action: "settle_return", return_courier: 150, refund_maker_pay: true })
      expect(gaveBack.status).toBe(200)
      expect(gaveBack.data.order).toMatchObject({ maker_pay_refunded: true, return_charge: 150 })
      expect((await money()).balance).toBe(before - 1650 - 150 + 1500)
      expect(await payable()).toMatchObject({ payable: 0, hold: "pay_given_back" })
    })
  })
})
