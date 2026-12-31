import { describe, expect, it } from "vitest"

import {
  EMPTY_SHIP_FORM,
  actionFromQuery,
  orderLinkClosedWhy,
  orderLinkShipBody,
  orderLinkShipReady,
  orderLinkShipSummary,
  orderLinkStatus,
  type OrderLinkCarrier,
} from "./order-link"

const can = (confirm: boolean, cancel: boolean, ship: boolean) => ({ confirm, cancel, ship })

describe("the no-sign-in order page", () => {
  it("opens on the email button's choice, and on nothing for anything else", () => {
    expect(actionFromQuery("?action=confirm")).toBe("confirm")
    expect(actionFromQuery("?action=cancel")).toBe("cancel")
    expect(actionFromQuery("?x=1&action=ship")).toBe("ship")
    for (const q of ["", "?action=", "?action=delete", "?action=CONFIRM", "?confirm=1"]) expect(actionFromQuery(q)).toBeNull()
  })

  it("says the order's state in plain words", () => {
    expect(orderLinkStatus("Pending").label).toBe("Waiting for you to confirm")
    expect(orderLinkStatus("Processing").label).toBe("Confirmed")
    expect(orderLinkStatus("Ready for Delivery").label).toBe("Confirmed")
    expect(orderLinkStatus("Shipped").label).toBe("Sent")
    expect(orderLinkStatus("Cancelled")).toEqual({ label: "Cancelled", color: "red" })
    expect(orderLinkStatus("Something new").label).toBe("Something new")
  })

  it("says why a choice is closed", () => {
    expect(orderLinkClosedWhy("confirm", { status: "Pending", can: can(true, true, false) })).toBeNull()
    expect(orderLinkClosedWhy("ship", { status: "Pending", can: can(true, true, false) })).toBe("Please confirm the order first.")
    expect(orderLinkClosedWhy("confirm", { status: "Processing", can: can(false, false, true) })).toBe("This order is already confirmed.")
    expect(orderLinkClosedWhy("cancel", { status: "Processing", can: can(false, false, true) })).toContain("cannot be cancelled here")
    expect(orderLinkClosedWhy("ship", { status: "Delivered", can: can(false, false, false) })).toBe("This order has already been delivered.")
    expect(orderLinkClosedWhy("ship", { status: "Processing", can: can(false, false, false) })).toContain("A courier is already booked for this order.")
    expect(orderLinkClosedWhy("ship", { status: "Processing", can: can(false, false, true) })).toBeNull()
    for (const a of ["confirm", "cancel", "ship"] as const) {
      expect(orderLinkClosedWhy(a, { status: "Cancelled", can: can(false, false, false) })).toBe("This order is cancelled.")
    }
  })
})

describe("Ship on the no-sign-in order page", () => {
  const shiprocket: OrderLinkCarrier = { id: "shiprocket", label: "Shiprocket", booking: "api", rates: true, pickup: true }
  const dtdc: OrderLinkCarrier = { id: "dtdc", label: "DTDC", booking: "api", rates: false, pickup: false }
  const post: OrderLinkCarrier = { id: "india_post", label: "India Post", booking: "manual", rates: false, pickup: false }
  const postByJyt: OrderLinkCarrier = { ...post, pickup_offer: { first_date: "2027-01-05", today_before: null, windows: ["10:00-14:00"] } }
  const form = { ...EMPTY_SHIP_FORM, weight: "800", length: "30", breadth: "20", height: "10" }

  it("sends what the portal's Ship form sends, and always that the summary was confirmed", () => {
    expect(orderLinkShipBody(EMPTY_SHIP_FORM, shiprocket)).toEqual({ carrier: "shiprocket", confirmed: true })
    expect(
      orderLinkShipBody({ ...form, courier: "7", pickupDate: "2027-01-06", pickupTime: "", declaredValue: "4000", ewayBill: " 123456789012 ", notes: "never sent for this courier" }, shiprocket)
    ).toEqual({
      carrier: "shiprocket",
      weight_grams: 800,
      dimensions_cm: { length: 30, breadth: 20, height: 10 },
      preferred_courier_id: "7",
      pickup_date: "2027-01-06",
      pickup_time: "14:00",
      declared_value: 4000,
      eway_bill: "123456789012",
      confirmed: true,
    })
    // A courier with no price list and no pickup gets neither field, whatever was typed before.
    expect(orderLinkShipBody({ ...form, courier: "7", pickupDate: "2027-01-06", height: "" }, dtdc)).toEqual({
      carrier: "dtdc",
      weight_grams: 800,
      dimensions_cm: { length: 30, breadth: 20 },
      confirmed: true,
    })
    // Booked by our team: the parcel and a note, nothing about value or pickup time.
    expect(orderLinkShipBody({ ...form, declaredValue: "4000", notes: "  fragile " }, post)).toEqual({
      carrier: "india_post",
      weight_grams: 800,
      dimensions_cm: { length: 30, breadth: 20, height: 10 },
      notes: "fragile",
      confirmed: true,
    })
    // India Post on our account: the measured parcel and the first day possible.
    expect(orderLinkShipBody({ ...EMPTY_SHIP_FORM, parcel: { weight: "800", length: "30", breadth: "20", height: "10", pickupDate: "" } }, postByJyt)).toEqual({
      carrier: "india_post",
      weight_grams: 800,
      dimensions_cm: { length: 30, breadth: 20, height: 10 },
      pickup_date: "2027-01-05",
      confirmed: true,
    })
  })

  it("shows the summary only once India Post has the whole parcel", () => {
    expect(orderLinkShipReady(EMPTY_SHIP_FORM, undefined)).toBe(false)
    expect(orderLinkShipReady(EMPTY_SHIP_FORM, shiprocket)).toBe(true)
    expect(orderLinkShipReady(EMPTY_SHIP_FORM, postByJyt)).toBe(false)
    expect(orderLinkShipReady({ ...EMPTY_SHIP_FORM, parcel: { weight: "800", length: "30", breadth: "20", height: "10", pickupDate: "2027-01-04" } }, postByJyt)).toBe(false)
    expect(orderLinkShipReady({ ...EMPTY_SHIP_FORM, parcel: { weight: "800", length: "30", breadth: "20", height: "10", pickupDate: "" } }, postByJyt)).toBe(true)
  })

  it("says the courier, the cost, the parcel and the pickup before anything is booked", () => {
    const rates = [{ courier_id: 7, courier_name: "Test Express", amount: 1234 }]
    expect(orderLinkShipSummary({ ...form, courier: "7", pickupDate: "2027-01-06", declaredValue: "4000" }, shiprocket, { rates })).toEqual([
      { label: "Courier", value: "Shiprocket · Test Express" },
      { label: "Cost", value: "₹1,234" },
      { label: "Parcel", value: "800 g · 30 × 20 × 10 cm" },
      { label: "Pickup", value: "2027-01-06 at 14:00" },
      { label: "Declared value", value: "₹4,000" },
    ])
    // No price known: it says so, it does not show a made-up one.
    const plain = orderLinkShipSummary(EMPTY_SHIP_FORM, dtdc)
    expect(plain.find((l) => l.label === "Cost")?.value).toBe("The courier's price for this parcel. It is not shown before booking.")
    expect(plain.find((l) => l.label === "Pickup")?.value).toBe("Not booked now")
    expect(plain.find((l) => l.label === "Parcel")?.value).toBe("The order's usual weight and size")
    const byPost = { ...EMPTY_SHIP_FORM, parcel: { weight: "800", length: "30", breadth: "20", height: "10", pickupDate: "" } }
    expect(orderLinkShipSummary(byPost, postByJyt, { indiaPostPrice: 96 }).slice(0, 4)).toEqual([
      { label: "Courier", value: "India Post" },
      { label: "Cost", value: "₹96" },
      { label: "Parcel", value: "800 g · 30 × 20 × 10 cm" },
      { label: "Pickup", value: "2027-01-05" },
    ])
    expect(orderLinkShipSummary(byPost, postByJyt).find((l) => l.label === "Cost")?.value).toBe("We could not get the price just now.")
  })
})
