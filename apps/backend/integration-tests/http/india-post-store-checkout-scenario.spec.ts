/**
 * India Post as a choice in a shop's checkout.
 *
 * A shopper sees the public price or no India Post at all, never JYT's contract
 * price. A relay that is down never stops a checkout. Nothing is booked by a
 * machine: a person books each parcel by hand, once.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/india-post-store-checkout-scenario
 */
// Read when the server boots, to register the provider; the fake relay's own
// address replaces it before the first question.
process.env.ENABLE_CARRIER_FULFILLMENT = "1"
process.env.INDIA_POST_API_URL = "http://127.0.0.1:9"
process.env.INDIA_POST_API_KEY = "relay-test-key"

const mockAlert = jest.fn(async (..._args: any[]) => undefined)
jest.mock("../../src/workflows/inventory_orders/lib/manual-booking-alert", () => ({
  ...jest.requireActual("../../src/workflows/inventory_orders/lib/manual-booking-alert"),
  sendManualBookingAlert: (...args: any[]) => mockAlert(...args),
}))

import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { openIndiaPostParcels, pollIndiaPostTracking, resetIndiaPostTrackingWait } from "../../src/lib/india-post/follow-parcels"
import { forgetIndiaPostQuotes } from "../../src/lib/india-post/quote"
import { INDIA_POST_STORE_PROVIDER } from "../../src/lib/india-post/store-parcel"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { startFakeIndiaPostBot } from "../helpers/fake-india-post-bot"
import { startFakeIndiaPostRelay } from "../helpers/fake-india-post-relay"
import { markSystemSessionPaidOutOfBand } from "../helpers/pick-payment-provider"
import { setupQuoteFixture, type QuoteFixture } from "../helpers/setup-quote-fixture"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(240 * 1000)

const JOB = "/admin/ops/maintenance-jobs/backfill-partner-shipping-options/run"
/** The answer's body, or the reason it was refused. */
const ok = (r: any) => {
  if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.data)}`)
  return r.data
}
const answer = (p: Promise<any>) => p.then((r) => r, (e) => e.response)

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let relay: Awaited<ReturnType<typeof startFakeIndiaPostRelay>>
  let bot: Awaited<ReturnType<typeof startFakeIndiaPostBot>>
  let admin: any
  let seller: QuoteFixture
  let store: { headers: Record<string, string> }

  const graph = (entity: string, fields: string[], filters: any = {}) =>
    getContainer().resolve(ContainerRegistrationKeys.QUERY).graph({ entity, fields, filters }).then((r: any) => r.data)
  const indiaPostOptions = () =>
    graph("shipping_option", ["id", "service_zone.fulfillment_set.location.id"], { provider_id: INDIA_POST_STORE_PROVIDER })
  const backfill = async (dry_run: boolean, params: any = {}) =>
    ok(await answer(api.post(JOB, { dry_run, params }, admin)))
  let ourLocationId: string
  /** JYT's own store sells in India, from its own place. */
  const ourOwnStore = async () => {
    const resolve = (key: string): any => getContainer().resolve(key)
    const ours = (await resolve(Modules.STORE).listStores({})).find((s: any) => s.id !== seller.storeId)
    const place = await resolve(Modules.STOCK_LOCATION).createStockLocations({
      name: "Our place",
      address: { address_1: "2 Example Lane", city: "Dharamshala", postal_code: "176215", country_code: "in" },
    })
    const set = await resolve(Modules.FULFILLMENT).createFulfillmentSets({
      name: `Our shipping ${place.id}`,
      type: "shipping",
      service_zones: [{ name: `India ${place.id}`, geo_zones: [{ type: "country", country_code: "in" }] }],
    })
    await resolve(ContainerRegistrationKeys.LINK).create({
      [Modules.STOCK_LOCATION]: { stock_location_id: place.id },
      [Modules.FULFILLMENT]: { fulfillment_set_id: set.id },
    })
    const channel = ours.default_sales_channel_id ?? (await resolve(Modules.SALES_CHANNEL).createSalesChannels({ name: "Ours" })).id
    await resolve(Modules.STORE).updateStores(ours.id, {
      default_location_id: place.id,
      default_sales_channel_id: channel,
    })
    ourLocationId = place.id
  }
  const indiaPostChanges = (out: any) =>
    (out.changes ?? out.result?.changes).filter((c: any) => c.field === INDIA_POST_STORE_PROVIDER)

  beforeAll(async () => {
    relay = await startFakeIndiaPostRelay()
    bot = await startFakeIndiaPostBot()
    process.env.INDIA_POST_API_URL = relay.url
    // The bot and API booking are on: a shopper's parcel must still not reach them.
    process.env.INDIA_POST_PROXY_URL = bot.url
    process.env.INDIA_POST_PROXY_API_KEY = "test-key"
    process.env.INDIA_POST_API_BOOKING = "1"
    process.env.INDIA_POST_CUSTOMER_ID = "1000000001"
    process.env.INDIA_POST_CONTRACTS = "SP_INLAND_PARCEL=40000001"
    process.env.INDIA_POST_NUMBER_RANGE = "ET00000001XIN-ET00000500XIN"
  })
  afterAll(async () => {
    delete process.env.ENABLE_CARRIER_FULFILLMENT
    for (const k of Object.keys(process.env)) if (k.startsWith("INDIA_POST_")) delete process.env[k]
    await Promise.all([relay.stop(), bot.stop()])
  })
  beforeEach(async () => {
    relay.reset()
    bot.reset()
    forgetIndiaPostQuotes()
    mockAlert.mockClear()
    process.env.INDIA_POST_TARIFF_SOURCE = "public"
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
    seller = await setupQuoteFixture(api, getContainer)
    await ourOwnStore()
    store = { headers: { "x-publishable-api-key": seller.publishableKey } }
  })

  const ADDRESS = {
    first_name: "Test",
    last_name: "Buyer",
    address_1: "1 Example Lane",
    city: "Dharamshala",
    province: "HP",
    postal_code: "176215",
    country_code: "in",
    phone: "+919000000001",
  }
  const cartFor = async (address: any = ADDRESS) =>
    (
      await api.post(
        "/store/carts",
        {
          region_id: seller.regionId,
          email: "buyer@example.com",
          items: [{ variant_id: seller.variantA.id, quantity: 2 }],
          shipping_address: address,
        },
        store
      )
    ).data.cart
  const readCart = async (id: string) =>
    (await api.get(`/store/carts/${id}?fields=*shipping_methods`, store)).data.cart
  const optionFor = async (cartId: string) =>
    (await api.get(`/store/shipping-options?cart_id=${cartId}`, store)).data.shipping_options.find(
      (o: any) => o.provider_id === INDIA_POST_STORE_PROVIDER
    )
  const price = async (cartId: string, optionId: string) => {
    const r = await answer(api.post(`/store/shipping-options/${optionId}/calculate`, { cart_id: cartId, data: {} }, store))
    return r.data?.shipping_option?.amount ?? r.data?.shipping_option?.calculated_price?.calculated_amount ?? null
  }
  const choose = (cartId: string, optionId: string) =>
    answer(api.post(`/store/carts/${cartId}/shipping-methods`, { option_id: optionId }, store))

  const placeOrder = async (cartId: string) => {
    const pc = (await api.post("/store/payment-collections", { cart_id: cartId }, store)).data.payment_collection
    await markSystemSessionPaidOutOfBand(getContainer(), pc.id)
    return answer(api.post(`/store/carts/${cartId}/complete`, {}, store))
  }
  /** A paid order that goes by India Post, handed to JYT. */
  const orderByIndiaPost = async () => {
    await backfill(false, { india_post: true })
    const cart = await cartFor()
    const option = await optionFor(cart.id)
    expect((await choose(cart.id, option.id)).status).toBe(200)
    const done = await placeOrder(cart.id)
    expect(done.data.type).toBe("order")
    return done.data.order
  }
  const send = (order: any) =>
    answer(
      api.post(
        `/partners/orders/${order.id}/fulfillments`,
        { items: order.items.map((i: any) => ({ id: i.id, quantity: i.quantity })), location_id: seller.locationId },
        { headers: seller.headers }
      )
    )
  const parcels = async (orderId: string) =>
    (
      await graph("order", ["id", "fulfillments.id", "fulfillments.data", "fulfillments.canceled_at"], { id: orderId })
    )[0].fulfillments
  const told = async (event: string) => {
    for (let i = 0; i < 40; i++) {
      const calls = mockAlert.mock.calls.filter((c) => c[1] === event)
      if (calls.length) return calls.map((c) => c[2])
      await new Promise((r) => setTimeout(r, 200))
    }
    return []
  }

  /* -------------------------------------------------------------- roll-out */

  it("stays off until it is asked for, then adds one option per open store and no more", async () => {
    const off = await setupQuoteFixture(api, getContainer)
    await api.post(`/admin/stores/${off.storeId}/disable`, {}, admin)

    await backfill(false)
    expect(await indiaPostOptions()).toEqual([])

    const preview = indiaPostChanges(await backfill(true, { india_post: true }))
    expect(preview.map((c: any) => c.id)).toEqual(expect.arrayContaining([seller.locationId, ourLocationId]))
    expect(preview.map((c: any) => c.id)).not.toContain(off.locationId)
    expect(await indiaPostOptions()).toEqual([])

    await backfill(false, { india_post: true })
    const made = await indiaPostOptions()
    expect(made).toHaveLength(preview.length)
    expect(indiaPostChanges(await backfill(false, { india_post: true }))).toEqual([])
    expect(await indiaPostOptions()).toHaveLength(made.length)
  })

  /* ----------------------------------------------------------------- price */

  it("shows the public price, and nothing while we only know the contract one", async () => {
    await backfill(false, { india_post: true })
    const cart = await cartFor()
    const option = await optionFor(cart.id)
    expect(await price(cart.id, option.id)).toBe(178)
    // Two pieces of 400 g, in the products' own box.
    const asked = relay.calls.find((c) => c.path.includes("tariff"))!
    expect(asked.query).toMatchObject({ weight: "800", "destination-pincode": "176215" })

    for (const source of ["contract", ""]) {
      forgetIndiaPostQuotes()
      relay.reset()
      process.env.INDIA_POST_TARIFF_SOURCE = source
      expect(await price(cart.id, option.id)).toBeNull()
      expect((await choose(cart.id, option.id)).status).toBeGreaterThanOrEqual(400)
      expect(relay.calls).toEqual([])
    }
  })

  it.each(["down", "hang", "refused", "zero"] as const)("a relay that is %s never stops the checkout", async (how) => {
    await backfill(false, { india_post: true })
    const cart = await cartFor()
    const option = await optionFor(cart.id)
    expect((await choose(cart.id, option.id)).status).toBe(200)

    forgetIndiaPostQuotes()
    relay.tariff = how
    // The buyer changes the cart: it works, and the choice that has no price is gone.
    const moved = await answer(
      api.post(`/store/carts/${cart.id}`, { shipping_address: { ...ADDRESS, postal_code: "110001" } }, store)
    )
    expect(moved.status).toBe(200)
    expect((await readCart(cart.id)).shipping_methods).toEqual([])
    expect((await choose(cart.id, option.id)).status).toBeGreaterThanOrEqual(400)
    // Every other way still works, up to the order.
    expect((await choose(cart.id, seller.shippingOptionId)).status).toBe(200)
    expect((await placeOrder(cart.id)).data.type).toBe("order")
  })

  it("is not offered from a place nobody collects from, or to a bad pincode", async () => {
    await backfill(false, { india_post: true })
    const cart = await cartFor()
    const option = await optionFor(cart.id)
    relay.noPickup.add("190001")
    expect(await price(cart.id, option.id)).toBeNull()
    relay.noPickup.clear()
    forgetIndiaPostQuotes()
    const odd = await cartFor({ ...ADDRESS, postal_code: "SW1A" })
    expect(await price(odd.id, option.id)).toBeNull()
  })

  it("is never paid in cash, whichever was chosen first", async () => {
    await backfill(false, { india_post: true })
    const cart = await cartFor()
    const option = await optionFor(cart.id)
    await choose(cart.id, option.id)
    const pc = (await api.post("/store/payment-collections", { cart_id: cart.id }, store)).data.payment_collection
    await answer(
      api.post(`/store/payment-collections/${pc.id}/payment-sessions`, { provider_id: "pp_system_default" }, store)
    )
    const done = await answer(api.post(`/store/carts/${cart.id}/complete`, {}, store))
    expect(done.data.type).not.toBe("order")
    expect(JSON.stringify(done.data)).toContain("India Post can't collect cash")
  })

  it("the buyer pays the price they were shown, also after it went up", async () => {
    await backfill(false, { india_post: true })
    const cart = await cartFor()
    await choose(cart.id, (await optionFor(cart.id)).id)
    relay.price = 400
    forgetIndiaPostQuotes()
    const done = await placeOrder(cart.id)
    expect(done.data.type).toBe("order")
    const [order] = await graph("order", ["id", "shipping_methods.amount"], { id: done.data.order.id })
    expect(Number(order.shipping_methods[0].amount)).toBe(178)
  })

  /* --------------------------------------------------------------- sending */

  it("goes to a person once, and no machine books it", async () => {
    const order = await orderByIndiaPost()
    const both = await Promise.all([send(order), send(order)])
    expect(both.filter((r) => r.status === 200)).toHaveLength(1)
    const [parcel, ...more] = await parcels(order.id)
    expect(more).toEqual([])
    expect(parcel.data).toMatchObject({ carrier: "india_post", booked_by: "jyt_team" })
    expect(parcel.data.waybill).toBeUndefined()

    const mails = await told("requested")
    expect(mails).toHaveLength(1)
    expect(mails[0]).toMatchObject({ orderId: order.id, shipmentId: parcel.id })
    expect(mails[0].notes).toContain("not on the contract account")
    expect(relay.count("process-articles")).toBe(0)
    expect(bot.asked).toHaveLength(0)

    // Nobody can put a second courier on the same parcel meanwhile.
    const second = await answer(
      api.post(`/admin/orders/${order.id}/shiprocket-label`, { fulfillment_id: parcel.id, carrier: "delhivery" }, admin)
    )
    expect(second.status).toBeGreaterThanOrEqual(400)
    expect(second.data.message).toContain("JYT's team is booking this parcel")

    // The number arrives, and tracking follows it like any other India Post parcel.
    const added = await answer(
      api.post(
        `/admin/orders/${order.id}/external-awb`,
        { fulfillment_id: parcel.id, carrier: "india_post", awb: "ET000000015IN", shipping_amount: 178 },
        admin
      )
    )
    expect(added.status).toBe(200)
    const [now] = await parcels(order.id)
    expect(now.data.waybill).toBe("ET000000015IN")
    expect([...openIndiaPostParcels([now])]).toEqual([["ET000000015IN", parcel.id]])
  })

  it("follows a number staff typed as 'India Post' in small letters, and a row saved the old way", async () => {
    const order = await orderByIndiaPost()
    await send(order)
    const [parcel] = await parcels(order.id)
    const added = await answer(
      api.post(`/admin/orders/${order.id}/external-awb`, { fulfillment_id: parcel.id, carrier: "India Post", awb: " et000000031in " }, admin)
    )
    expect(added.status).toBe(200)
    const [now] = await parcels(order.id)
    expect(now.data).toMatchObject({ carrier: "india_post", waybill: "ET000000031IN" })
    expect([...openIndiaPostParcels([now])]).toEqual([["ET000000031IN", parcel.id]])

    // A row from before: `india post`, number in small letters, on the data and on the label.
    const pg: any = getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(
      `update fulfillment set data = data || '{"carrier":"india post","waybill":"et000000031in","tracking_number":"et000000031in"}'::jsonb where id = ?`,
      [parcel.id]
    )
    await pg.raw(`update fulfillment_label set tracking_number = lower(tracking_number) where fulfillment_id = ?`, [parcel.id])
    const shipped = async () => (await graph("fulfillment", ["id", "shipped_at", "delivered_at", "data"], { id: parcel.id }))[0]
    expect((await shipped()).shipped_at).toBeFalsy()

    // India Post's lookup answers in capitals; the old row is still found and moves.
    process.env.INDIA_POST_API_URL = relay.url
    process.env.INDIA_POST_API_KEY = relay.key
    resetIndiaPostTrackingWait()
    relay.tracking = { ET000000031IN: [{ event: "Item Booked", at: "2027-01-05T10:00:00Z" }] }
    await pollIndiaPostTracking(getContainer())
    expect(relay.calls.filter((c) => c.path.includes("tracking")).at(-1)!.body.bulk).toContain("ET000000031IN")
    const moved = await shipped()
    expect(moved.shipped_at).toBeTruthy()
    expect(moved.delivered_at).toBeFalsy()
    expect(moved.data.tracking_events.at(-1)).toMatchObject({ status: "Picked up", scan: "Item Booked", location: "Test S.O" })
  })

  it("cancelling before it is booked tells the team not to book it", async () => {
    const order = await orderByIndiaPost()
    await send(order)
    const [parcel] = await parcels(order.id)
    const r = await answer(
      api.post(`/admin/orders/${order.id}/fulfillments/${parcel.id}/cancel`, {}, admin)
    )
    expect(r.status).toBe(200)
    const [mail] = await told("cancelled")
    expect(mail.reason).toContain("Don't book it")
  })

  it("cancelling after it is booked says the number is still live at India Post", async () => {
    const order = await orderByIndiaPost()
    await send(order)
    const [parcel] = await parcels(order.id)
    await api.post(
      `/admin/orders/${order.id}/external-awb`,
      { fulfillment_id: parcel.id, carrier: "india_post", awb: "ET000000029IN" },
      admin
    )
    await api.post(`/admin/orders/${order.id}/fulfillments/${parcel.id}/cancel`, {}, admin)
    const [mail] = await told("cancelled")
    expect(mail).toMatchObject({ awb: "ET000000029IN" })
    expect(mail.reason).toContain("no way to cancel it")
  })
})
