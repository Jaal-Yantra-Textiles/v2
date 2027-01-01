import {
  daysOnTheWay,
  isParcelLate,
  looksLikeIndiaPost,
  needsDeliveryByHand,
  parcelCarrier,
  parcelCarrierName,
  parcelItems,
  parcelWaybill,
} from "../parcels-to-confirm"
import { PENDING_WORK_BUCKETS } from "../pending-work"

const NOW = new Date("2026-12-22T06:00:00Z").getTime()
const daysAgo = (n: number) => new Date(NOW - n * 864e5).toISOString()

// The two real parcels this box was built for (prod, 2026-12-22).
const rune = {
  id: "ful_rune",
  shipped_at: daysAgo(11),
  delivered_at: null,
  canceled_at: null,
  data: { carrier: "india_post", waybill: "LP993777063IN" },
  labels: [{ tracking_number: "LP993777063IN", tracking_url: "https://www.indiapost.gov.in/track-and-trace" }],
}
const jan = {
  id: "ful_jan",
  shipped_at: daysAgo(0),
  delivered_at: null,
  canceled_at: null,
  data: {},
  labels: [{ tracking_number: "LP994730442IN", tracking_url: "https://www.indiapost.gov.in/x" }],
}

describe("parcels to mark delivered — the rules", () => {
  it("a shipped, unarrived parcel on a carrier nothing reads waits for a person", () => {
    expect(needsDeliveryByHand(rune)).toBe(true)
    // No carrier recorded at all (a shipment made by hand): we cannot be reading it.
    expect(needsDeliveryByHand(jan)).toBe(true)
    expect(needsDeliveryByHand({ ...rune, data: { carrier: "Blue Dart" } })).toBe(true)
  })

  it("a parcel on a carrier we read closes itself, so it is not listed", () => {
    for (const carrier of ["delhivery", "DTDC", "shiprocket"]) {
      expect(needsDeliveryByHand({ ...rune, data: { carrier } })).toBe(false)
    }
    // An AWB attached by hand keeps its carrier under external_attachment.
    expect(needsDeliveryByHand({ ...rune, data: { external_attachment: { carrier: "dtdc" } } })).toBe(false)
  })

  it("not shipped, already delivered or cancelled is not waiting", () => {
    expect(needsDeliveryByHand({ ...rune, shipped_at: null })).toBe(false)
    expect(needsDeliveryByHand({ ...rune, delivered_at: daysAgo(1) })).toBe(false)
    expect(needsDeliveryByHand({ ...rune, canceled_at: daysAgo(1) })).toBe(false)
    expect(needsDeliveryByHand(null)).toBe(false)
  })

  it("reads the carrier and waybill from the fulfilment, else its label", () => {
    expect(parcelCarrier({ data: { carrier: "India Post" } })).toBe("india_post")
    expect(parcelCarrier(jan)).toBe("")
    expect(parcelWaybill(rune)).toBe("LP993777063IN")
    expect(parcelWaybill(jan)).toBe("LP994730442IN")
    expect(parcelWaybill({ data: {}, labels: [] })).toBeNull()
  })

  it("names India Post from the carrier, the article number or the link", () => {
    expect(looksLikeIndiaPost(rune)).toBe(true)
    expect(looksLikeIndiaPost(jan)).toBe(true)
    expect(looksLikeIndiaPost({ data: {}, labels: [{ tracking_number: "X1", tracking_url: "https://www.indiapost.gov.in/t" }] })).toBe(true)
    // A named other carrier is never renamed, even with a look-alike number.
    expect(looksLikeIndiaPost({ data: { carrier: "ups", waybill: "LP993777063IN" } })).toBe(false)
    expect(parcelCarrierName({ data: { carrier: "blue_dart" } })).toBe("Blue Dart")
    expect(parcelCarrierName({ data: {}, labels: [] })).toBe("Carrier not recorded")
  })

  it("late after a week in India, three weeks abroad", () => {
    expect(daysOnTheWay(rune, NOW)).toBe(11)
    expect(isParcelLate(rune, "au", NOW)).toBe(false)
    expect(isParcelLate(rune, "IN", NOW)).toBe(true)
    expect(isParcelLate({ shipped_at: daysAgo(22) }, "si", NOW)).toBe(true)
    expect(isParcelLate({ shipped_at: daysAgo(7) }, "in", NOW)).toBe(false)
    // Unknown destination is treated as abroad.
    expect(isParcelLate(rune, null, NOW)).toBe(false)
    expect(isParcelLate({ shipped_at: "not a date" }, "in", NOW)).toBe(false)
  })
})

describe("parcels to mark delivered — the rows", () => {
  it("lists the longest on the way first, with what a person needs to act", () => {
    const items = parcelItems(
      [
        { fulfillment: jan, order: { id: "order_jan", display_id: 5027, email: "j@example.com", country_code: "si" } },
        { fulfillment: rune, order: { id: "order_lars", display_id: 5022, email: "r@example.com", country_code: "au" } },
      ],
      NOW
    )
    expect(items.map((i) => i.label)).toEqual(["Order #5022", "Order #5027"])
    expect(items[0].sublabel).toBe("India Post · LP993777063IN · sent 11 days ago · to AU")
    expect(items[1].sublabel).toBe("India Post · LP994730442IN · sent today · to SI")
    expect(items[0].href).toBe("/orders/order_lars")
    expect(items[0].status).toBe("on the way")
    // The board must never offer to close a parcel itself.
    expect(items.every((i) => i.remove === null)).toBe(true)
  })

  it("a parcel whose order cannot be found is still shown", () => {
    const [item] = parcelItems([{ fulfillment: { ...rune, shipped_at: daysAgo(30) }, order: null }], NOW)
    expect(item.label).toBe("ful_rune")
    expect(item.href).toBeNull()
    expect(item.status).toBe("check it arrived")
  })

  it("is a box on the Pending work board, on us", () => {
    const box = PENDING_WORK_BUCKETS.find((b) => b.key === "parcels-to-confirm")
    expect(box?.side).toBe("us")
    expect(box?.label).toBe("Parcels to mark delivered")
  })
})
