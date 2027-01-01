/**
 * India Post tracking: one spelling per courier, numbers without case, the
 * scan detail kept, and a pushed delivery that is written down and never
 * applied by itself. PURE parts; the flow is in
 * integration-tests/http/india-post-tracking-shows.spec.ts.
 */
import {
  carrierId,
  INDIA_POST_SPELLINGS,
  isIndiaPost,
  parcelNumber,
  parcelNumberSpellings,
  sameParcelNumber,
} from "../../carrier-name"
import { openIndiaPostParcels } from "../follow-parcels"
import {
  dueForUnconfirmedAlert,
  noteReportedDelivery,
  REPORTED_DELIVERY_KEY,
  reportedDelivery,
  UNCONFIRMED_ALERT_AFTER_MS,
  unconfirmedDeliveryNotice,
} from "../reported-delivery"
import { indiaPostPush, indiaPostTracking, REPORTED_NOT_CONFIRMED } from "../../../modules/shipping-providers/india-post/tracking"
import {
  appendTrackingEvent,
  appendTrackingEvents,
  shipmentStatusFromTracking,
  trackingEventRecords,
} from "../../../workflows/inventory_orders/lib/shipment-tracking"
import { savedScanEvents } from "../../../workflows/orders/fulfillment-tracking"
import { deriveFulfillmentState } from "../../../workflows/orders/shiprocket-attach-awb"

const AWB = "ZZ000000021IN"
const pushed = (event_description: string, more: Record<string, unknown> = {}) =>
  indiaPostPush({
    article_number: AWB,
    event_date: "2027-01-05",
    event_time: "08:37:52",
    event_office_name: "EXAMPLE SO",
    event_description,
    receiver_name: "Asha Example",
    ...more,
  })!

describe("one spelling per courier", () => {
  it.each(["India Post", " india post ", "india_post", "INDIA-POST", "IndiaPost", "india  post"])("%s is India Post", (typed) => {
    expect(carrierId(typed)).toBe("india_post")
    expect(isIndiaPost(typed)).toBe(true)
  })
  it("leaves every other courier as typed, lower case", () => {
    expect(carrierId(" DTDC ")).toBe("dtdc")
    expect(carrierId("Blue Dart")).toBe("blue dart")
    expect(carrierId("india postal")).toBe("india postal")
    expect(carrierId(null)).toBe("")
    expect(isIndiaPost("post")).toBe(false)
  })
  it("knows how old rows spelled it", () => {
    for (const s of INDIA_POST_SPELLINGS) expect(isIndiaPost(s)).toBe(true)
  })
})

describe("a parcel number", () => {
  it("is stored in capitals without spaces", () => {
    expect(parcelNumber(" zz000000021in ")).toBe(AWB)
    expect(parcelNumber("ZZ 0000 00021 IN")).toBe(AWB)
    expect(parcelNumber(undefined)).toBe("")
  })
  it("is the same parcel in any case, and nothing is never a match", () => {
    expect(sameParcelNumber("zz000000021in", AWB)).toBe(true)
    expect(sameParcelNumber(AWB, "ZZ000000022IN")).toBe(false)
    expect(sameParcelNumber("", "")).toBe(false)
    expect(sameParcelNumber(null, undefined)).toBe(false)
  })
  it("is looked up as typed, in capitals and in small letters", () => {
    expect(parcelNumberSpellings("Zz000000021in")).toEqual(["Zz000000021in", AWB, "zz000000021in"])
    expect(parcelNumberSpellings(AWB)).toEqual([AWB, "zz000000021in"])
    expect(parcelNumberSpellings(" ")).toEqual([])
  })
  it("a hand-attached parcel under an old spelling and in small letters is followed", () => {
    const open = openIndiaPostParcels([
      { id: "ful_old", data: { carrier: "india post", waybill: "zz000000021in" } },
      { id: "ful_new", data: { carrier: "india_post", tracking_number: "ZZ000000022IN" } },
      { id: "ful_other", data: { carrier: "dtdc", waybill: "D123" } },
      { id: "ful_none", data: { carrier: "India Post" } },
    ])
    expect([...open]).toEqual([[AWB, "ful_old"], ["ZZ000000022IN", "ful_new"]])
  })
})

describe("a pushed delivery", () => {
  it("is worded so that nothing reads it as delivered", () => {
    const p = pushed("Item Delivered(Addressee)")
    expect(p.confirm).toBe(true)
    expect(p.tracking.current_status).toBe(REPORTED_NOT_CONFIRMED)
    expect(REPORTED_NOT_CONFIRMED.toLowerCase()).not.toContain("deliver")
    expect(shipmentStatusFromTracking({ current_status: p.tracking.current_status })).toBeNull()
    expect(deriveFulfillmentState(undefined, p.tracking.current_status)).toBe("pending")
  })
  it("keeps India Post's word, office and time, and nobody's name", () => {
    const p = pushed("Item Delivered(Addressee)")
    expect(p.tracking.events).toEqual([
      { timestamp: "2027-01-05T03:07:52.000Z", status: "Item Delivered(Addressee)", location: "EXAMPLE SO", scan_type: REPORTED_NOT_CONFIRMED },
    ])
    expect(JSON.stringify(p.tracking)).not.toContain("Asha")
  })
  it("a failed attempt and an unknown word keep their detail and confirm nothing", () => {
    expect(pushed("Item Delivered", { non_delivery_reason: "Door locked" })).toMatchObject({
      confirm: false,
      tracking: { current_status: "Not delivered", events: [{ status: "Item Delivered: Door locked", scan_type: "Not delivered" }] },
    })
    const odd = pushed("To be delivered")
    expect(odd).toMatchObject({ confirm: false, tracking: { current_status: "Update received", events: [{ status: "To be delivered" }] } })
    expect(shipmentStatusFromTracking({ current_status: odd.tracking.current_status })).toBeNull()
  })
})

describe("the history keeps the scan", () => {
  const NOW = "2027-01-06T00:00:00.000Z"
  it("writes one line per scan with word, office and time, oldest first", () => {
    const [answer] = indiaPostTracking([
      {
        data: [
          {
            booking_details: { article_number: AWB },
            tracking_details: [
              { date: "2027-01-05", time: "12:00:00", event: "Bag Dispatched", office: "EXAMPLE HUB" },
              { date: "2027-01-05", time: "08:00:00", event: "Item Booked", office: "EXAMPLE SO" },
              { date: "2027-01-05", time: "13:00:00", event: "Something new", office: "EXAMPLE HUB" },
            ],
          },
        ],
      },
    ])
    const lines = trackingEventRecords(answer, NOW, { scans: true })
    expect(lines.map((l) => [l.at, l.status, l.scan, l.location])).toEqual([
      ["2027-01-05T02:30:00.000Z", "Picked up", "Item Booked", "EXAMPLE SO"],
      ["2027-01-05T06:30:00.000Z", "In transit", "Bag Dispatched", "EXAMPLE HUB"],
      ["2027-01-05T07:30:00.000Z", "Update received", "Something new", "EXAMPLE HUB"],
    ])
    expect(lines.every((l) => l.received_at === NOW && !l.unconfirmed)).toBe(true)
  })
  it("other couriers keep the one line they always had", () => {
    expect(trackingEventRecords({ current_status: "IN TRANSIT", current_status_code: 18, events: [{ timestamp: "x", status: "y" }] }, NOW)).toEqual([
      { at: null, received_at: NOW, status: "IN TRANSIT", status_code: 18 },
    ])
  })
  it("the same scan pushed twice, or pushed and then looked up, is one line", () => {
    const p = pushed("Bag Close").tracking
    const once = appendTrackingEvents(null, trackingEventRecords(p, NOW, { scans: true }), p.raw)
    const twice = appendTrackingEvents(once, trackingEventRecords(p, "2027-01-06T01:00:00.000Z", { scans: true }))
    expect(twice.tracking_events).toHaveLength(1)
    // Another scan between, then the first one again from the hourly lookup.
    const later = appendTrackingEvents(twice, trackingEventRecords(pushed("Item Dispatched", { event_time: "09:00:00" }).tracking, NOW, { scans: true }))
    const again = appendTrackingEvents(later, trackingEventRecords(p, NOW, { scans: true }))
    expect(again.tracking_events.map((e: any) => e.scan)).toEqual(["Bag Close", "Item Dispatched"])
    expect(again.last_webhook).toEqual(p.raw)
  })
  it("two different scans with one status are both kept", () => {
    const a = trackingEventRecords(pushed("Bag Close").tracking, NOW, { scans: true })
    const b = trackingEventRecords(pushed("Bag Received", { event_time: "10:00:00" }).tracking, NOW, { scans: true })
    expect(appendTrackingEvents(appendTrackingEvents(null, a), b).tracking_events).toHaveLength(2)
  })
  it("a line without a time is only skipped when it repeats the last one", () => {
    const line = { at: null, received_at: NOW, status: "IN TRANSIT", status_code: 18 }
    const one = appendTrackingEvent(null, line)
    expect(appendTrackingEvent(one, line).tracking_events).toHaveLength(1)
    expect(appendTrackingEvent(one, { ...line, status: "REACHED" }).tracking_events).toHaveLength(2)
  })
  it("a reported delivery is marked as not confirmed on its line", () => {
    const p = pushed("Item Delivered").tracking
    expect(trackingEventRecords(p, NOW, { scans: true, unconfirmed: true })).toEqual([
      { at: "2027-01-05T03:07:52.000Z", received_at: NOW, status: REPORTED_NOT_CONFIRMED, status_code: null, location: "EXAMPLE SO", scan: "Item Delivered", unconfirmed: true },
    ])
  })
})

describe("a reported delivery waits for confirmation", () => {
  const AT = "2027-01-05T04:00:00.000Z"
  const t0 = Date.parse(AT)
  it("is noted once: a second push does not move its time", () => {
    const first = noteReportedDelivery({ keep: 1 }, AT, "2027-01-05T03:07:52.000Z")
    expect(first).toEqual({ keep: 1, [REPORTED_DELIVERY_KEY]: { reported_at: AT, scan_at: "2027-01-05T03:07:52.000Z", alerted_at: null } })
    expect(noteReportedDelivery(first, "2027-01-09T00:00:00.000Z", null)).toEqual(first)
  })
  it("staff hear after 24 hours, and once", () => {
    const blob = noteReportedDelivery(null, AT, null)
    expect(dueForUnconfirmedAlert(blob, t0 + UNCONFIRMED_ALERT_AFTER_MS - 1)).toBe(false)
    expect(dueForUnconfirmedAlert(blob, t0 + UNCONFIRMED_ALERT_AFTER_MS)).toBe(true)
    const told = { [REPORTED_DELIVERY_KEY]: { ...blob[REPORTED_DELIVERY_KEY], alerted_at: "2027-01-06T04:30:00.000Z" } }
    expect(dueForUnconfirmedAlert(told, t0 + 10 * UNCONFIRMED_ALERT_AFTER_MS)).toBe(false)
  })
  it("a parcel nobody reported, or a broken note, alerts nobody", () => {
    for (const blob of [null, {}, { [REPORTED_DELIVERY_KEY]: "yes" }, { [REPORTED_DELIVERY_KEY]: { reported_at: "soon" } }]) {
      expect(reportedDelivery(blob as any)).toBeNull()
      expect(dueForUnconfirmedAlert(blob as any, t0 + 10 * UNCONFIRMED_ALERT_AFTER_MS)).toBe(false)
    }
  })
  it("the bell names the parcel and the day, in India time", () => {
    const n = unconfirmedDeliveryNotice(AWB, "2027-01-05T20:00:00.000Z", { inventory_shipment_id: "01FAKESHIPMENT" })
    expect(n.title).toBe("India Post said delivered, still not confirmed")
    expect(n.description).toContain(`on 6 Jan that parcel ${AWB} was delivered`)
    expect(n.metadata).toMatchObject({ awb: AWB, inventory_shipment_id: "01FAKESHIPMENT", reason: "delivery_reported_not_confirmed" })
  })
})

describe("saved scans for the tracking tools", () => {
  it("newest first, the courier's word, and a reported delivery said as reported", () => {
    const events = savedScanEvents([
      { at: "2027-01-05T02:30:00.000Z", received_at: "2027-01-05T03:00:00.000Z", status: "Picked up", scan: "Item Booked", location: "EXAMPLE SO" },
      { at: null, received_at: "2027-01-04T00:00:00.000Z", status: "Pickup scheduled" },
      { at: "2027-01-07T03:00:00.000Z", received_at: "2027-01-07T03:05:00.000Z", status: REPORTED_NOT_CONFIRMED, scan: "Item Delivered", unconfirmed: true },
      { status: "no time" },
      null,
    ])
    expect(events).toEqual([
      { timestamp: "2027-01-07T03:00:00.000Z", status: `Item Delivered (${REPORTED_NOT_CONFIRMED})`, location: "", scan_type: "unconfirmed" },
      { timestamp: "2027-01-05T02:30:00.000Z", status: "Item Booked", location: "EXAMPLE SO", scan_type: "Picked up" },
      { timestamp: "2027-01-04T00:00:00.000Z", status: "Pickup scheduled", location: "", scan_type: "Pickup scheduled" },
    ])
    expect(savedScanEvents(undefined)).toEqual([])
  })
})
