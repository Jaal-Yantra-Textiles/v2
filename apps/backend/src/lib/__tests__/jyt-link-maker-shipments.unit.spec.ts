import {
  isLinkMakerOrderId,
  isReturningToSender,
  linkMakerShipmentView,
  parseMakerLabelRequest,
} from "../jyt-link-maker-shipments"
import type { MakerOrderRow } from "../jyt-link-maker-orders"

const ROW: MakerOrderRow = {
  id: "lmo_1",
  partner_id: "ptr_sila",
  instance_audience: "sila-api.example.com",
  reference_id: "order_1",
  display_ref: "#1001",
  maker_partner_id: "ptr_maker",
  status: "released",
  maker_paid_by: "partner",
  ship_to: { name: "Buyer", phone: "9000000002", address_1: "2 Road", city: "Pune", state: "MH", pincode: "411001" },
  lines: [{ item_id: "lmi_1", title: "Shawl", quantity: 2, unit_price: 1500, amount: 3000 }],
  maker_pay: 3000,
  courier_estimate: 150,
  held_amount: 150,
  created_at: "2026-12-26T06:00:00.000Z",
}
const FROM = { location_id: "sloc_1", name: "Workshop" }

describe("a maker order, as the maker is shown it", () => {
  it("reads like any order to ship for a seller, marked as coming from an instance", () => {
    const v = linkMakerShipmentView(ROW, "Sila", FROM)!
    expect(v).toMatchObject({
      source: "link",
      order_id: "lmo_1",
      display_id: null,
      display_ref: "#1001",
      seller_name: "Sila",
      status: "new",
      can_accept: true,
      can_book: true,
      blocked_reason: null,
      ship_from: { location_id: "sloc_1", name: "Workshop" },
      ship_to: { name: "Buyer", city: "Pune", province: "MH", postal_code: "411001", country_code: "in" },
      items: [{ title: "Shawl", quantity: 2 }],
      shipment: null,
    })
  })

  it("says what the maker is paid and by whom; a seller-paid order warns not to book before being paid", () => {
    const direct = linkMakerShipmentView(ROW, "Sila", FROM)!
    expect(direct.pay).toMatchObject({ amount: 3000, currency: "inr", paid_by: "seller", confirmed_at: null })
    expect(direct.pay.note).toMatch(/only once you have been paid/)
    const byJyt = linkMakerShipmentView({ ...ROW, maker_paid_by: "jyt" }, "Sila", FROM)!
    expect(byJyt.pay).toMatchObject({ paid_by: "jyt", note: "JYT pays you for this order." })
  })

  it("never shows the seller's balance, what was held or charged, or the buyer's email", () => {
    const text = JSON.stringify(
      linkMakerShipmentView(
        { ...ROW, held_amount: 777, charged_amount: 888, courier_estimate: 999, ship_to: { ...ROW.ship_to, email: "buyer@x.test" } },
        "Sila",
        FROM
      )
    )
    for (const secret of ["777", "888", "999", "buyer@x.test", "sila-api.example.com"]) expect(text).not.toContain(secret)
  })

  it.each(["awaiting_funds", "canceled"] as const)("a %s order is not the maker's to see", (status) => {
    expect(linkMakerShipmentView({ ...ROW, status }, "Sila", FROM)).toBeNull()
  })

  it("without a ship-from address the order can be accepted but no label booked, and says why", () => {
    const v = linkMakerShipmentView(ROW, "Sila", null)!
    expect(v).toMatchObject({ can_accept: true, can_book: false })
    expect(v.blocked_reason).toMatch(/ship-from location/)
  })

  it("a booked order shows its parcel and can no longer be accepted or booked", () => {
    const v = linkMakerShipmentView(
      {
        ...ROW,
        status: "label_booked",
        carrier: "dtdc",
        awb: "D123",
        tracking_url: "https://t/D123",
        maker_paid_confirmed_at: "2026-12-26T08:00:00.000Z",
        metadata: { label: { booked_at: "2026-12-26T08:00:00.000Z" } },
      },
      "Sila",
      FROM
    )!
    expect(v).toMatchObject({
      status: "label_booked",
      can_accept: false,
      can_book: false,
      shipment: { fulfillment_id: "lmo_1", carrier: "dtdc", awb: "D123", booked_at: "2026-12-26T08:00:00.000Z" },
      pay: { confirmed_at: "2026-12-26T08:00:00.000Z" },
    })
  })

  it("knows its ids from a JYT store order's", () => {
    expect(isLinkMakerOrderId("lmo_01ABC")).toBe(true)
    expect(isLinkMakerOrderId("order_01ABC")).toBe(false)
    expect(isLinkMakerOrderId(undefined)).toBe(false)
  })
})

describe("what a maker sends to book a label", () => {
  it("takes a carrier and a weight; sizes only when all three are there", () => {
    expect(parseMakerLabelRequest({ carrier: "DTDC", weight_grams: "1800.4" })).toEqual({
      carrier: "dtdc",
      weight_grams: 1800,
      dimensions_cm: undefined,
    })
    expect(
      parseMakerLabelRequest({ carrier: "delhivery", weight_grams: 500, dimensions_cm: { length: 30, width: 20, height: 5 } }).dimensions_cm
    ).toEqual({ length: 30, width: 20, height: 5 })
    expect(parseMakerLabelRequest({ carrier: "delhivery", weight_grams: 500, dimensions_cm: { length: 30 } }).dimensions_cm).toBeUndefined()
  })

  it.each([
    [{ weight_grams: 500 }, /Choose a carrier/],
    [{ carrier: "fedex", weight_grams: 500 }, /Choose a carrier/],
    [{ carrier: "dtdc" }, /weight in grams/],
    [{ carrier: "dtdc", weight_grams: -5 }, /weight in grams/],
    [undefined, /Choose a carrier/],
  ])("refuses %j", (body, message) => {
    expect(() => parseMakerLabelRequest(body)).toThrow(message)
  })
})

describe("a maker order: what the maker can still do, and a parcel coming back", () => {
  it("can decline until a label is booked, can cancel a label until pickup", () => {
    expect(linkMakerShipmentView(ROW, "Sila", FROM)).toMatchObject({ can_decline: true, can_cancel_label: false, returned: null })
    expect(linkMakerShipmentView({ ...ROW, status: "label_booked", awb: "D1", carrier: "dtdc" }, "Sila", FROM)).toMatchObject({
      can_decline: false,
      can_cancel_label: true,
    })
    expect(linkMakerShipmentView({ ...ROW, status: "shipped", awb: "D1", carrier: "dtdc" }, "Sila", FROM)).toMatchObject({
      can_decline: false,
      can_cancel_label: false,
    })
  })

  it("a returned parcel stays in the maker's list and says it is coming back", () => {
    const view = linkMakerShipmentView(
      { ...ROW, status: "returned", awb: "D1", carrier: "dtdc", return_kind: "rto", returned_at: "2026-12-27T06:00:00.000Z" },
      "Sila",
      FROM
    )
    expect(view).toMatchObject({
      status: "shipped",
      returned: { kind: "rto", at: "2026-12-27T06:00:00.000Z", settled: false },
    })
  })

  it.each([
    ["RTO In Transit", true],
    ["RTO Delivered", true],
    ["Returned to origin", true],
    ["Returning to Shipper", true],
    ["In Transit", false],
    ["Delivered", false],
    ["Out for delivery", false],
    ["", false],
  ])("the courier's word %p means coming back: %p", (word, back) => {
    expect(isReturningToSender(word)).toBe(back)
  })
})
