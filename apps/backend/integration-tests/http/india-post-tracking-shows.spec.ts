/**
 * India Post tracking that must not get lost: a delivery pushed while their
 * tracking is shut, a number typed in small letters, the scan detail, and the
 * door a sender's "test this URL" button knocks on. All against a stand-in;
 * nothing here may reach the real relay.
 *
 * Run:
 *   pnpm test:integration:http:shared ./integration-tests/http/india-post-tracking-shows
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { forgetIndiaPostQuotes } from "../../src/lib/india-post/quote"
import { pollIndiaPostTracking, resetIndiaPostTrackingWait } from "../../src/lib/india-post/follow-parcels"
import { REPORTED_DELIVERY_KEY } from "../../src/lib/india-post/reported-delivery"
import { REPORTED_NOT_CONFIRMED } from "../../src/modules/shipping-providers/india-post/tracking"
import { completeManualInventoryShipment } from "../../src/workflows/inventory_orders/manual-inventory-shipment"
import { createAdminUser, getAuthHeaders } from "../helpers/create-admin-user"
import { startFakeIndiaPostRelay } from "../helpers/fake-india-post-relay"
import { indiaPostScenario } from "../helpers/india-post-scenario"
import { getSharedTestEnv, setupSharedTestSuite } from "./shared-test-setup"

jest.setTimeout(180 * 1000)

const HOUR = 60 * 60_000

setupSharedTestSuite(() => {
  const { api, getContainer } = getSharedTestEnv()
  let relay: Awaited<ReturnType<typeof startFakeIndiaPostRelay>>
  let admin: any
  const { fail, partner, order, send, bookingOf, seenByPartner } = indiaPostScenario(api, getContainer, () => admin)

  const env = (vars: Record<string, string>) => Object.assign(process.env, vars)
  const clearEnv = () => {
    for (const k of Object.keys(process.env)) if (k.startsWith("INDIA_POST_")) delete process.env[k]
    delete process.env.SHIPPING_WEBHOOK_SECRET
  }

  beforeAll(async () => {
    relay = await startFakeIndiaPostRelay()
  })
  afterAll(async () => {
    clearEnv()
    await relay.stop()
  })
  beforeEach(async () => {
    relay.reset()
    clearEnv()
    forgetIndiaPostQuotes()
    resetIndiaPostTrackingWait()
    env({
      INDIA_POST_API_URL: relay.url,
      INDIA_POST_API_KEY: relay.key,
      INDIA_POST_API_BOOKING: "1",
      INDIA_POST_CUSTOMER_ID: "1000000001",
      INDIA_POST_CONTRACTS: "SP_INLAND_PARCEL=11111111",
      INDIA_POST_NUMBER_RANGE: "ZZ00000001XIN-ZZ00000100XIN",
      INDIA_POST_WEBHOOK_TOKEN: "ip-token",
    })
    await createAdminUser(getContainer())
    admin = await getAuthHeaders(api)
  })

  const sql = async (q: string, args: any[] = []) =>
    (await (getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any).raw(q, args)).rows
  /** A parcel booked with the stand-in, and its number. */
  const booked = async (tag: string) => {
    const who = await partner(tag)
    const o = await order(who)
    const sent = await send(who, o.id)
    expect(sent.status).toBe(200)
    const shipmentId = sent.data.shipment.id as string
    const b = await bookingOf(shipmentId)
    expect((await fail(api.post(`/admin/courier-bookings/${b.id}/approve`, {}, admin))).status).toBeLessThan(300)
    for (let i = 0; i < 100; i++) {
      const now = await bookingOf(shipmentId)
      if (now.status === "confirmed") return { who, orderId: o.id, shipmentId, awb: now.article_number as string }
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error("the parcel was never booked")
  }
  const shipment = async (id: string) => (await sql(`select status, awb, carrier, metadata from inventory_shipment where id = ?`, [id]))[0]
  const until = async (id: string, ok: (s: any) => boolean) => {
    for (let i = 0; i < 60; i++) {
      const s = await shipment(id)
      if (ok(s)) return s
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error(`still ${JSON.stringify(await shipment(id))}`)
  }
  const push = (body: any) => fail(api.post(`/webhooks/shipping/track?carrier=india_post&token=ip-token`, body))
  const event = (awb: string, event_description: string, more: Record<string, unknown> = {}) => ({
    article_number: awb,
    article_type: "BUSINESS_PARCEL",
    event_date: "2027-01-05",
    event_time: "08:37:52",
    event_office_name: "EXAMPLE SO",
    event_code: event_description.toUpperCase().replace(/ /g, "_"),
    event_description,
    non_delivery_reason: "",
    receiver_name: "Asha Example",
    tariff: 241,
    ...more,
  })
  const bells = async (awb: string) =>
    (
      await (getContainer().resolve(Modules.NOTIFICATION) as any).listNotifications({ channel: "feed" }, { take: 1000 })
    ).filter((n: any) => n?.data?.metadata?.awb === awb && n?.data?.metadata?.reason === "delivery_reported_not_confirmed")
  const lines = (s: any) => (s.metadata?.tracking_events ?? []) as any[]
  /**
   * A scan moves the status first and writes its history line second, as two
   * writes. A test that goes on at the status alone can read the history, or
   * send the next scan, before that line is saved; so wait for the line.
   */
  const pickedUp = (s: any) => s.status === "picked_up" && lines(s).some((l) => l.status === "Picked up")

  it("keeps a delivery pushed while India Post's tracking is shut, tells staff once after a day, and confirms it later", async () => {
    const p = await booked("shut")
    const t0 = Date.now()
    // Their tracking says no: nothing is asked for six hours from now.
    await pollIndiaPostTracking(getContainer())
    expect(relay.count("tracking")).toBe(1)

    await push(event(p.awb, "Item Booked", { event_time: "07:00:00" }))
    await until(p.shipmentId, pickedUp)

    // The delivery arrives inside those six hours.
    expect((await push(event(p.awb, "Item Delivered"))).status).toBe(200)
    const kept = await until(p.shipmentId, (s) => !!s.metadata?.[REPORTED_DELIVERY_KEY])
    expect(relay.count("tracking")).toBe(1)
    expect(kept.status).toBe("picked_up")
    expect(lines(kept).at(-1)).toMatchObject({
      status: REPORTED_NOT_CONFIRMED,
      scan: "Item Delivered",
      location: "EXAMPLE SO",
      at: "2027-01-05T03:07:52.000Z",
      unconfirmed: true,
    })
    expect(JSON.stringify(kept.metadata)).not.toContain("Asha")
    // The order it belongs to has not moved either, and the partner still reads "picked up".
    expect((await seenByPartner(p.who, p.orderId, p.shipmentId)).row.status).toBe("picked_up")

    // Pushed a second time: one line, the first time kept.
    const count = lines(kept).length
    await push(event(p.awb, "Item Delivered"))
    await new Promise((r) => setTimeout(r, 1500))
    const again = await shipment(p.shipmentId)
    expect(lines(again)).toHaveLength(count)
    expect(again.metadata[REPORTED_DELIVERY_KEY]).toEqual(kept.metadata[REPORTED_DELIVERY_KEY])
    expect(again.status).toBe("picked_up")

    // A day on, their tracking still shut: one bell, however often the hour comes round.
    await pollIndiaPostTracking(getContainer(), { now: () => t0 + 23 * HOUR })
    expect(await bells(p.awb)).toHaveLength(0)
    await pollIndiaPostTracking(getContainer(), { now: () => t0 + 25 * HOUR })
    await pollIndiaPostTracking(getContainer(), { now: () => t0 + 26 * HOUR })
    await Promise.all([
      pollIndiaPostTracking(getContainer(), { now: () => t0 + 27 * HOUR }),
      pollIndiaPostTracking(getContainer(), { now: () => t0 + 27 * HOUR }),
    ])
    const told = await bells(p.awb)
    expect(told).toHaveLength(1)
    expect(told[0].data.description).toContain(p.awb)
    expect((await shipment(p.shipmentId)).status).toBe("picked_up")

    // Their tracking opens and agrees: only now is it delivered, and nobody is told again.
    relay.tracking = {
      [p.awb]: [
        { event: "Item Delivered", at: "2027-01-05T03:07:52Z" },
        { event: "Item Booked", at: "2027-01-04T10:00:00Z" },
      ],
    }
    await pollIndiaPostTracking(getContainer(), { now: () => t0 + 40 * HOUR })
    const done = await shipment(p.shipmentId)
    expect(done.status).toBe("delivered")
    expect(lines(done).at(-1)).toMatchObject({ status: "Delivered", scan: "Item Delivered", location: "Test S.O" })
    await pollIndiaPostTracking(getContainer(), { now: () => t0 + 80 * HOUR })
    expect(await bells(p.awb)).toHaveLength(1)
  })

  it("a delivery their tracking confirms within the day raises no bell", async () => {
    const p = await booked("soon")
    const t0 = Date.now()
    relay.tracking = { [p.awb]: [{ event: "Item Booked", at: "2027-01-04T10:00:00Z" }] }
    await push(event(p.awb, "Item Delivered"))
    // Asked at once, and their tracking does not agree yet.
    const kept = await until(p.shipmentId, (s) => !!s.metadata?.[REPORTED_DELIVERY_KEY] && pickedUp(s))
    expect(lines(kept).map((l) => l.status)).toEqual(expect.arrayContaining([REPORTED_NOT_CONFIRMED, "Picked up"]))
    relay.tracking[p.awb].unshift({ event: "Item Delivered", at: "2027-01-05T10:00:00Z" })
    await pollIndiaPostTracking(getContainer(), { now: () => t0 + HOUR })
    expect((await shipment(p.shipmentId)).status).toBe("delivered")
    await pollIndiaPostTracking(getContainer(), { now: () => t0 + 48 * HOUR })
    expect(await bells(p.awb)).toHaveLength(0)
  })

  it("a word we do not know, and a failed attempt, are kept and move nothing", async () => {
    const p = await booked("words")
    await push(event(p.awb, "To be delivered"))
    const odd = await until(p.shipmentId, (s) => lines(s).at(-1)?.scan === "To be delivered")
    expect(odd.status).toBe("created")
    expect(lines(odd).at(-1)).toMatchObject({ status: "Update received", location: "EXAMPLE SO" })
    await push(event(p.awb, "Item Delivered", { non_delivery_reason: "Door locked", event_time: "09:00:00" }))
    const failed = await until(p.shipmentId, (s) => lines(s).at(-1)?.status === "Not delivered")
    expect(failed.status).toBe("created")
    expect(failed.metadata[REPORTED_DELIVERY_KEY]).toBeUndefined()
    expect(lines(failed).at(-1).scan).toBe("Item Delivered: Door locked")
  })

  it("finds a parcel whose number was saved in small letters, and saves staff's typing in capitals", async () => {
    const p = await booked("case")
    // A row from before numbers were capitalised.
    await sql(`update inventory_shipment set awb = lower(awb), tracking_number = lower(tracking_number) where id = ?`, [p.shipmentId])
    await push(event(p.awb, "Item Booked"))
    await until(p.shipmentId, pickedUp)
    relay.tracking = { [p.awb]: [{ event: "Bag Dispatched", at: "2027-01-06T10:00:00Z" }] }
    await pollIndiaPostTracking(getContainer())
    expect((await shipment(p.shipmentId)).status).toBe("in_transit")
    // India Post is asked in capitals, whatever the row holds.
    expect(relay.calls.filter((c) => c.path.includes("tracking")).at(-1)!.body.bulk).toContain(p.awb)

    // Staff type a number by hand for a parcel the team books.
    delete process.env.INDIA_POST_API_BOOKING
    const who = await partner("typed")
    const o = await order(who)
    const sent = await send(who, o.id)
    expect(sent.status).toBe(200)
    await completeManualInventoryShipment(getContainer(), {
      orderId: o.id,
      shipmentId: sent.data.shipment.id,
      awb: " yx 000000091in ",
    })
    const typed = await shipment(sent.data.shipment.id)
    expect(typed).toMatchObject({ awb: "YX000000091IN", status: "created", carrier: "india_post" })
    await push(event("YX000000091IN", "Item Booked"))
    await until(sent.data.shipment.id, pickedUp)
  })

  it("answers a test knock with GET or HEAD the same to everyone, and changes nothing", async () => {
    const p = await booked("knock")
    const before = JSON.stringify(await shipment(p.shipmentId))
    const calls = relay.calls.length
    const answers = [] as any[]
    for (const qs of ["", "?carrier=india_post", "?carrier=india_post&token=ip-token", "?carrier=india_post&token=wrong", "?carrier=nobody&token=x", `?carrier=india_post&token=ip-token&article_number=${p.awb}`]) {
      answers.push(await fail(api.get(`/webhooks/shipping/track${qs}`, { headers: { "x-webhook-token": "wrong" } })))
    }
    for (const a of answers) {
      expect(a.status).toBe(200)
      expect(a.data).toBe("OK")
    }
    expect((await fail(api.head(`/webhooks/shipping/track?carrier=india_post`))).status).toBe(200)
    await new Promise((r) => setTimeout(r, 500))
    expect(JSON.stringify(await shipment(p.shipmentId))).toBe(before)
    expect(relay.calls.length).toBe(calls)
    // The real door is as shut as before.
    expect((await fail(api.post(`/webhooks/shipping/track?carrier=india_post&token=wrong`, event(p.awb, "Item Booked")))).status).toBe(401)
    expect((await fail(api.post(`/webhooks/shipping/track?carrier=india_post`, event(p.awb, "Item Booked")))).status).toBe(401)
    expect(JSON.stringify(await shipment(p.shipmentId))).toBe(before)
  })
})
