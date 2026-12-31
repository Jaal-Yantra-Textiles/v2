import { describe, expect, it } from "vitest"

import {
  carrierLabel,
  isBookedIndiaPost,
  isBookingPending,
  isWaitingForJyt,
} from "./carrier-label"

describe("carrierLabel", () => {
  it("names the known carriers", () => {
    expect(carrierLabel("dtdc")).toBe("DTDC")
    expect(carrierLabel("india_post")).toBe("India Post")
    expect(carrierLabel("delhivery")).toBe("Delhivery")
    expect(carrierLabel("shiprocket")).toBe("Shiprocket")
  })

  it("title-cases an unknown id instead of showing snake_case", () => {
    expect(carrierLabel("blue_dart")).toBe("Blue Dart")
  })

  it("returns empty for a missing carrier", () => {
    expect(carrierLabel(null)).toBe("")
    expect(carrierLabel(undefined)).toBe("")
  })
})

describe("isBookingPending", () => {
  it("is true only for booking_pending", () => {
    expect(isBookingPending({ status: "booking_pending" })).toBe(true)
    expect(isBookingPending({ status: "pickup_scheduled" })).toBe(false)
    expect(isBookingPending({ status: "created" })).toBe(false)
    expect(isBookingPending(null)).toBe(false)
  })
})

describe("isWaitingForJyt", () => {
  it("is a parcel JYT must confirm, never one that is booked or booked by hand", () => {
    expect(isWaitingForJyt({ status: "booking_pending", booking_stage: "waiting_confirm" })).toBe(true)
    expect(isWaitingForJyt({ status: "booking_pending", booking_stage: "requested" })).toBe(false)
    expect(isWaitingForJyt({ status: "booking_pending" })).toBe(false)
    expect(isWaitingForJyt({ status: "created", booking_stage: "waiting_confirm" })).toBe(false)
    expect(isWaitingForJyt(null)).toBe(false)
  })
})

describe("isBookedIndiaPost", () => {
  it("is true for a booked India Post parcel with an AWB", () => {
    expect(isBookedIndiaPost({ carrier: "india_post", status: "created", awb: "EE123IN" })).toBe(true)
  })

  it("is false while waiting, cancelled, without AWB, or for another carrier", () => {
    expect(isBookedIndiaPost({ carrier: "india_post", status: "booking_pending", awb: null })).toBe(false)
    expect(isBookedIndiaPost({ carrier: "india_post", status: "cancelled", awb: "EE123IN" })).toBe(false)
    expect(isBookedIndiaPost({ carrier: "india_post", status: "created" })).toBe(false)
    expect(isBookedIndiaPost({ carrier: "delhivery", status: "created", awb: "123" })).toBe(false)
  })
})
