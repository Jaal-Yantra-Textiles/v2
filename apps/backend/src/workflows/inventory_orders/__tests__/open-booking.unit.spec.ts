import { findOpenBooking, openBookingMessage } from "../lib/manual-carriers"

describe("findOpenBooking — one open booking at a time (partner side)", () => {
  it("blocks while a booking is waiting or not yet picked up", () => {
    for (const status of ["booking_pending", "created", "pickup_scheduled"]) {
      expect(findOpenBooking([{ id: "s1", carrier: "delhivery", awb: "4171", status }])).toEqual({
        id: "s1",
        carrier: "delhivery",
        awb: "4171",
        status,
      })
    }
  })

  it("allows a new booking once the open one is cancelled or the goods are moving", () => {
    for (const status of ["cancelled", "picked_up", "in_transit", "out_for_delivery", "delivered", "rto"]) {
      expect(findOpenBooking([{ id: "s1", carrier: "dtdc", status }])).toBeNull()
    }
    expect(findOpenBooking([])).toBeNull()
    expect(findOpenBooking(null)).toBeNull()
    expect(findOpenBooking([null, undefined])).toBeNull()
  })

  it("finds the open booking among cancelled and moving ones, newest first", () => {
    const open = findOpenBooking([
      { id: "old", carrier: "delhivery", status: "cancelled", created_at: "2026-11-01" },
      { id: "moving", carrier: "dtdc", status: "in_transit", created_at: "2026-11-10" },
      { id: "a", carrier: "india_post", status: "booking_pending", created_at: "2026-11-20" },
      { id: "b", carrier: "delhivery", status: "created", created_at: "2026-11-29" },
    ])
    expect(open?.id).toBe("b")
  })

  it("names the carrier and AWB in the message", () => {
    expect(openBookingMessage({ id: "s", carrier: "delhivery", awb: "41712510000151", status: "created" })).toBe(
      "This order already has an open Delhivery booking (AWB 41712510000151). Cancel it before booking another shipment."
    )
    expect(openBookingMessage({ id: "s", carrier: "india_post", awb: null, status: "booking_pending" })).toBe(
      "This order already has an open India Post booking. Cancel it before booking another shipment."
    )
  })
})
