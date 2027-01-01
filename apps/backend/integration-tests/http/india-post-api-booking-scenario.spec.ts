/**
 * India Post through its own API (our relay): live prices, bookings that can't
 * be undone, and tracking. All against a stand-in; nothing here may reach the
 * real relay.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/india-post-api-booking-scenario
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { startCourierBooking } from "../../src/lib/courier-booking/book"
import { takeIndiaPostNumber } from "../../src/lib/courier-booking/numbers"
import { forgetIndiaPostQuotes } from "../../src/lib/india-post/quote"
import { pollIndiaPostTracking } from "../../src/lib/india-post/follow-parcels"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { startFakeIndiaPostBot } from "../helpers/fake-india-post-bot"
import { startFakeIndiaPostRelay } from "../helpers/fake-india-post-relay"
import { indiaPostScenario, PARCEL } from "../helpers/india-post-scenario"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

const RANGE = { prefix: "ZZ", first: 1, last: 100, country: "IN" }

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let relay: Awaited<ReturnType<typeof startFakeIndiaPostRelay>>
  let bot: Awaited<ReturnType<typeof startFakeIndiaPostBot>>
  let admin: any
  const { fail, partner, order, send, bookingOf, settled, seenByPartner, confirm, cancel, balance } = indiaPostScenario(
    api,
    getContainer,
    () => admin
  )

  const env = (vars: Record<string, string>) => Object.assign(process.env, vars)
  const clearEnv = () => {
    for (const k of Object.keys(process.env)) if (k.startsWith("INDIA_POST_")) delete process.env[k]
  }
  /** Prices only; the bot books. */
  const useBot = () => {
    delete process.env.INDIA_POST_API_BOOKING
    env({ INDIA_POST_PROXY_URL: bot.url, INDIA_POST_PROXY_API_KEY: "test-key" })
  }

  beforeAll(async () => {
    relay = await startFakeIndiaPostRelay()
    bot = await startFakeIndiaPostBot()
  })
  afterAll(async () => {
    clearEnv()
    await relay.stop()
    await bot.stop()
  })
  beforeEach(async () => {
    relay.reset()
    bot.reset()
    clearEnv()
    forgetIndiaPostQuotes()
    env({
      INDIA_POST_API_URL: relay.url,
      INDIA_POST_API_KEY: relay.key,
      INDIA_POST_API_BOOKING: "1",
      INDIA_POST_CUSTOMER_ID: "1000000001",
      INDIA_POST_CONTRACTS: "SP_INLAND_PARCEL=11111111",
      INDIA_POST_NUMBER_RANGE: "ZZ00000001XIN-ZZ00000100XIN",
    })
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
  })

  const approve = (id: string, body: any = {}) => fail(api.post(`/admin/courier-bookings/${id}/approve`, body, admin))
  const sql = async (q: string, args: any[] = []) =>
    (await (getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any).raw(q, args)).rows
  const query = (over: Record<string, any> = {}) => {
    const { weight_grams, dimensions_cm: d } = PARCEL
    return new URLSearchParams({ weight_grams, ...d, ...over } as any).toString()
  }
  const price = (who: any, orderId: string, over = {}) =>
    fail(api.get(`/partners/inventory-orders/${orderId}/india-post-price?${query(over)}`, who.headers))
  /** Asked for by a partner, waiting for approval. */
  const asked = async (who: any, buyer: "jyt" | "own" = "jyt") => {
    const o = await order(who, buyer)
    const sent = await send(who, o.id)
    expect(sent.status).toBe(200)
    return { orderId: o.id, shipmentId: sent.data.shipment.id as string, ...(await bookingOf(sent.data.shipment.id)) }
  }
  const done = async (shipmentId: string, status: string) => {
    for (let i = 0; i < 100; i++) {
      const b = await bookingOf(shipmentId)
      if (b.status === status) return b
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error(`still ${(await bookingOf(shipmentId)).status}, not ${status}`)
  }

  /* --------------------------------------------------------------- price */

  it("shows a partner the live price before they send, and only for their own order", async () => {
    const [who, other] = [await partner("price"), await partner("other")]
    const o = await order(who)
    expect((await price(who, o.id)).data.india_post_price).toEqual({ state: "priced", price: 178, by_hand: false, reason: null })
    const asked = relay.calls.find((c) => c.path.includes("tariff"))!
    expect(asked.query).toMatchObject({ "source-pincode": "370020", "destination-pincode": "176215", weight: "800" })
    expect((await price(other, o.id)).status).toBeGreaterThanOrEqual(400)
    expect((await price(who, o.id, { weight_grams: "" })).status).toBe(400)
    // Another partner's address must not be readable through its price.
    const theirs = await order(other)
    expect((await price(who, o.id, { from_location_id: theirs.from })).status).toBeGreaterThanOrEqual(400)
    relay.price = 1200
    forgetIndiaPostQuotes()
    expect((await price(who, o.id)).data.india_post_price).toMatchObject({ price: 1200, by_hand: true })
  })

  it("refuses a parcel nobody collects, with the reason, and saves nothing", async () => {
    const who = await partner("nopick")
    const o = await order(who)
    relay.noPickup.add("370020")
    expect((await price(who, o.id)).data.india_post_price).toMatchObject({ state: "not_offered" })
    const refused = await send(who, o.id)
    expect(refused.status).toBe(400)
    expect(refused.data.message).toBe("India Post does not collect parcels from 370020.")
    const { data } = await api.get(`/partners/inventory-orders/${o.id}`, who.headers)
    expect(data.inventoryOrder.shipments ?? []).toEqual([])
  })

  it("the price decides the limits, also for the bot, and five at once stay inside the day", async () => {
    useBot()
    const who = await partner("day")
    relay.price = 700
    bot.total = 700
    const orders = [await order(who), await order(who), await order(who), await order(who), await order(who)]
    const sent = await Promise.all(orders.map((o) => send(who, o.id)))
    const rows = await Promise.all(sent.map((r) => settled(r.data.shipment.id)))
    // Rs 700 each, 770 set aside: three, and a fourth never fits in the 690 left.
    expect(rows.filter((r) => r.status === "awaiting_confirmation").length).toBeLessThanOrEqual(4)
    expect(rows.filter((r) => r.status === "awaiting_confirmation").length).toBeGreaterThanOrEqual(3)
    expect(rows.filter((r) => r.status !== "not_booked").reduce((n, r) => n + r.price_paise!, 0)).toBeLessThanOrEqual(300_000)

    const rich = await partner("rich")
    relay.price = 1100
    forgetIndiaPostQuotes()
    const big = await bookingOf((await send(rich, (await order(rich)).id)).data.shipment.id)
    expect(big).toMatchObject({ status: "not_booked", quoted_paise: 110_000 })
    expect(big.error).toContain("₹1100")
  })

  it.each(["down", "hang", "zero"] as const)("still takes the parcel when prices are %s, and never invents one", async (how) => {
    useBot()
    const who = await partner("noprice")
    const o = await order(who)
    relay.tariff = how
    expect((await price(who, o.id)).data.india_post_price).toMatchObject({ state: "unknown", price: null })
    const sent = await send(who, o.id)
    expect(sent.status).toBe(200)
    expect(await settled(sent.data.shipment.id)).toMatchObject({ quoted_paise: null, max_total_paise: 100_000 })
  })

  /* ------------------------------------------------------------- booking */

  it("books nothing until staff approve, then confirms, labels and charges once", async () => {
    const who = await partner("api")
    const b = await asked(who, "own")
    expect(b).toMatchObject({ status: "needs_approval", booker: "api", quoted_paise: 17_800, article_number: null })
    await startCourierBooking(getContainer(), b.id)
    expect(relay.count("process-articles")).toBe(0)
    expect((await seenByPartner(who, b.orderId, b.shipmentId)).row.courier_booking.state).toBe("waiting_confirm")
    expect((await confirm(b.id)).data.message).toContain("Approve this parcel first")
    const staff = await api.get(`/admin/inventory-orders/${b.orderId}`, admin)
    const row = staff.data.inventoryOrder.shipments.find((s: any) => s.id === b.shipmentId)
    expect(row.courier_booking).toMatchObject({ can_approve: true, can_confirm: false, quoted: 178 })
    expect(row.courier_booking.line).toContain("can't cancel")

    const taps = await Promise.all([approve(b.id), approve(b.id), approve(b.id)])
    expect(taps.filter((r) => r.status === 202)).toHaveLength(1)
    const real = await done(b.shipmentId, "confirmed")
    expect(relay.booked).toHaveLength(1)
    expect(relay.booked[0]).toMatchObject({ barcode_no: real.article_number, contract_id: "11111111", bulk_reference: b.id })
    expect(real).toMatchObject({ price_paise: 17_800, confirmed_by: real.approved_by })
    const seen = await seenByPartner(who, b.orderId, b.shipmentId)
    expect(seen.row).toMatchObject({ status: "created", awb: real.article_number, label_url: expect.any(String) })
    expect(await balance(who.id)).toEqual([{ kind: "charge", amount: -178 }])
    expect((await confirm(b.id)).data.already_confirmed).toBe(true)
    expect(await balance(who.id)).toHaveLength(1)
  })

  it("a partner cannot approve", async () => {
    const who = await partner("sneak")
    const b = await asked(who)
    const tried = await fail(api.post(`/admin/courier-bookings/${b.id}/approve`, {}, who.headers))
    expect(tried.status).toBe(401)
    expect((await bookingOf(b.shipmentId)).status).toBe("needs_approval")
  })

  it.each(["cut", "gateway", "silent"] as const)("an answer that is %s is unclear: the number is kept and it is never sent again", async (how) => {
    const who = await partner("unclear")
    const b = await asked(who, "own")
    relay.book = how
    await approve(b.id)
    const row = await done(b.shipmentId, "unclear")
    expect(row.article_number).toMatch(/^ZZ\d{9}IN$/)
    relay.reset()
    await startCourierBooking(getContainer(), b.id)
    expect((await approve(b.id)).status).toBe(400)
    const url = `/admin/inventory-orders/${b.orderId}/shipments/${b.shipmentId}/india-post-bot`
    expect((await fail(api.post(url, {}, admin))).status).toBe(409)
    expect(relay.count("process-articles")).toBe(0)
    expect(await balance(who.id)).toEqual([])
  })

  it.each(["refused", "not_sent", "not_enabled"] as const)("a booking that is %s was certainly not made, and goes again on a new number", async (how) => {
    const who = await partner("again")
    const b = await asked(who)
    relay.book = how
    await approve(b.id)
    const row = await done(b.shipmentId, "not_booked")
    expect(row.article_number).toBeNull()
    relay.book = "ok"
    const url = `/admin/inventory-orders/${b.orderId}/shipments/${b.shipmentId}/india-post-bot`
    expect((await fail(api.post(url, {}, admin))).status).toBe(202)
    // Sending it again is not approving it.
    expect(await bookingOf(b.shipmentId)).toMatchObject({ status: "needs_approval", approved_by: null })
    await approve(b.id)
    await done(b.shipmentId, "confirmed")
    const used = await sql(`select number from india_post_number where courier_booking_id = ?`, [b.id])
    expect(new Set(used.map((r: any) => r.number)).size).toBe(2)
  })

  it("does not book when the price rose above what was allowed", async () => {
    const who = await partner("rose")
    const b = await asked(who, "own")
    relay.price = 400
    forgetIndiaPostQuotes()
    await approve(b.id)
    expect((await done(b.shipmentId, "not_booked")).error).toContain("₹400")
    expect(relay.count("process-articles")).toBe(0)
  })

  it("a higher charge than quoted, or a missing label, is staff's to look at", async () => {
    const who = await partner("more")
    const b = await asked(who, "own")
    relay.charged = 236
    await approve(b.id)
    expect((await done(b.shipmentId, "awaiting_confirmation")).error).toContain("₹236")
    expect(await balance(who.id)).toEqual([])

    relay.charged = null
    relay.label = false
    const c = await asked(who, "own")
    await approve(c.id)
    await done(c.shipmentId, "confirmed")
    expect((await seenByPartner(who, c.orderId, c.shipmentId)).row.label_url).toBeNull()
  })

  it("cancelling says the parcel is still booked at India Post, and asks them nothing", async () => {
    const who = await partner("cancel")
    const early = await asked(who)
    await cancel(early.id)
    expect((await approve(early.id)).status).toBe(400)
    const b = await asked(who, "own")
    await approve(b.id)
    const real = await done(b.shipmentId, "confirmed")
    const calls = relay.calls.length
    const gone = await cancel(b.id)
    expect(gone.data.courier_booking.line).toContain(`India Post can't cancel ${real.article_number}`)
    expect(relay.calls.length).toBe(calls)
    expect((await balance(who.id)).reduce((n: number, e: any) => n + e.amount, 0)).toBe(0)
  })

  it("finishes a booking with the booker it was asked of, not the one switched on later", async () => {
    const who = await partner("switch")
    const b = await asked(who)
    useBot()
    expect((await approve(b.id)).status).toBe(400)
    expect(bot.asked).toHaveLength(0)
    expect((await bookingOf(b.shipmentId)).status).toBe("needs_approval")
  })

  /* ------------------------------------------------------------- numbers */

  it("gives every booking its own number, at once and until they run out", async () => {
    const small = { ...RANGE, prefix: "YY", last: 12 }
    const all = await Promise.allSettled(
      Array.from({ length: 15 }, (_, i) => takeIndiaPostNumber(getContainer(), small, `cbk_test_${i}`))
    )
    const got = all.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []))
    expect(got).toHaveLength(12)
    expect(new Set(got.map((g) => g.number)).size).toBe(12)
    expect(Math.min(...got.map((g) => g.left))).toBe(0)
    await sql(`update india_post_number set deleted_at = now() where prefix = 'YY'`)
    await expect(takeIndiaPostNumber(getContainer(), small, "cbk_late")).rejects.toThrow("used up")
  })

  /* ------------------------------------------------------------ tracking */

  it("does not ask again every hour while India Post has not enabled tracking, and starts by itself", async () => {
    const who = await partner("track")
    const b = await asked(who)
    await approve(b.id)
    const { article_number: awb } = await done(b.shipmentId, "confirmed")
    const status = async () => (await seenByPartner(who, b.orderId, b.shipmentId)).row.status
    let at = Date.now()
    const poll = () => pollIndiaPostTracking(getContainer(), { now: () => at })
    await poll()
    at += 60 * 60_000
    await poll()
    await poll()
    expect(relay.count("tracking")).toBe(1)
    expect(await status()).toBe("created")

    relay.tracking = { [awb!]: [{ event: "Item Booked", at: "2027-01-05T10:00:00Z" }] }
    at += 6 * 60 * 60_000
    await poll()
    expect(await status()).toBe("picked_up")
    relay.tracking[awb!].unshift({ event: "Item Delivered", at: "2027-01-07T10:00:00Z" })
    at += 60 * 60_000
    await poll()
    expect(await status()).toBe("delivered")
    // Nothing left on the road: nothing to ask.
    const calls = relay.count("tracking")
    at += 60 * 60_000
    await poll()
    const last = relay.calls.filter((c) => c.path.includes("tracking")).at(-1)!
    expect(relay.count("tracking") === calls || !last.body.bulk.includes(awb)).toBe(true)
  })

  it("India Post's own pushes move a parcel, and a delivery only counts once their tracking agrees", async () => {
    env({ INDIA_POST_WEBHOOK_TOKEN: "ip-token", SHIPPING_WEBHOOK_SECRET: "couriers-token" })
    const who = await partner("push")
    const b = await asked(who)
    await approve(b.id)
    const awb = (await done(b.shipmentId, "confirmed")).article_number!
    const shipment = async () =>
      (await sql(`select status, metadata from inventory_shipment where id = ?`, [b.shipmentId]))[0]
    const push = (body: any, qs = "carrier=india_post&token=ip-token", headers = {}) =>
      fail(api.post(`/webhooks/shipping/track?${qs}`, body, { headers }))
    const event = (event_code: string, event_description: string, more = {}) => ({
      article_number: awb, article_type: "BUSINESS_PARCEL", event_date: "2027-01-05", event_time: "08:37:52",
      event_office_name: "EXAMPLE SO", event_code, event_description, non_delivery_reason: "",
      receiver_name: "Asha Example", tariff: 241, ...more,
    })
    const until = async (ok: (s: any) => boolean) => {
      for (let i = 0; i < 60; i++) {
        const s = await shipment()
        if (ok(s)) return s
        await new Promise((r) => setTimeout(r, 200))
      }
      throw new Error(`still ${JSON.stringify(await shipment())}`)
    }
    const says = (word: string) => (s: any) => s.metadata?.tracking_events?.at(-1)?.status === word

    // The wrong door: no token, the other couriers' token, and their door with India Post's.
    for (const qs of ["carrier=india_post", "carrier=india_post&token=couriers-token", "carrier=delhivery&token=ip-token"]) {
      expect((await push(event("BAG_CLOSE", "Bag Close"), qs)).status).toBe(401)
    }
    delete process.env.INDIA_POST_WEBHOOK_TOKEN
    expect((await push(event("BAG_CLOSE", "Bag Close"), "carrier=india_post&token=")).status).toBe(401)
    env({ INDIA_POST_WEBHOOK_TOKEN: "ip-token" })
    expect((await shipment()).status).toBe("created")

    // As JSON, and as text the way another courier once sent it. Nobody's name is kept.
    expect((await push(event("ITEM_BOOK", "Item Booked"))).status).toBe(200)
    await until((s) => s.status === "picked_up")
    await push(JSON.stringify(event("BAG_CLOSE", "Bag Close")), undefined, { "content-type": "text/plain" })
    const moving = await until((s) => s.status === "in_transit")
    expect(JSON.stringify(moving.metadata)).not.toContain("Asha")

    // Not a delivery: a failed attempt, and words we don't know.
    await push(event("ITEM_DELIVERY", "Item Delivered", { non_delivery_reason: "Door locked" }))
    expect((await until(says("Not delivered"))).status).toBe("in_transit")
    await push(event("X", "To be delivered"))
    expect((await until(says("Update received"))).status).toBe("in_transit")

    // "Delivered" while their tracking says otherwise moves nothing.
    relay.tracking = { [awb]: [{ event: "Item Booked", at: "2027-01-05T10:00:00Z" }] }
    const asks = relay.count("tracking")
    await push(event("ITEM_DELIVERY", "Item Delivered"))
    for (let i = 0; i < 60 && relay.count("tracking") === asks; i++) await new Promise((r) => setTimeout(r, 200))
    expect(relay.count("tracking")).toBe(asks + 1)
    expect(relay.calls.filter((c) => c.path.includes("tracking")).at(-1)!.body.bulk).toEqual([awb])
    await new Promise((r) => setTimeout(r, 1000))
    expect((await shipment()).status).toBe("in_transit")

    relay.tracking[awb].unshift({ event: "Item Delivered", at: "2027-01-07T10:00:00Z" })
    await push(event("ITEM_DELIVERY", "Item Delivered"))
    await until((s) => s.status === "delivered")
    // A late scan does not bring it back, and an unknown number is simply answered.
    await push(event("BAG_CLOSE", "Bag Close", { event_time: "23:10:00" }))
    expect((await push(event("BAG_CLOSE", "Bag Close", { article_number: "ZZ999999999IN" }))).status).toBe(200)
    await until(says("In transit"))
    expect((await shipment()).status).toBe("delivered")
    delete process.env.SHIPPING_WEBHOOK_SECRET
  })
})
