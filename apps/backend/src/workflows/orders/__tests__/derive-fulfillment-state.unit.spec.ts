import { deriveFulfillmentState } from "../shiprocket-attach-awb"

/**
 * #437 — auto-sync mapping from a Shiprocket tracking status onto a coarse
 * fulfillment state. Codes mirror the carrier client's scanTypeForStatus.
 */
describe("deriveFulfillmentState (#437)", () => {
  it("maps Shiprocket status codes", () => {
    expect(deriveFulfillmentState(7)).toBe("delivered")
    expect(deriveFulfillmentState(6)).toBe("shipped")
    expect(deriveFulfillmentState(42)).toBe("shipped")
    // created / not-yet-shipped codes stay pending
    expect(deriveFulfillmentState(1)).toBe("pending")
    expect(deriveFulfillmentState(5)).toBe("pending")
  })

  it("falls back to the status text when no code is present", () => {
    expect(deriveFulfillmentState(undefined, "Delivered")).toBe("delivered")
    expect(deriveFulfillmentState(undefined, "In Transit")).toBe("shipped")
    expect(deriveFulfillmentState(undefined, "Out for Delivery")).toBe("shipped")
    expect(deriveFulfillmentState(undefined, "Picked Up")).toBe("shipped")
    // not yet in transit → conservative pending (no status change)
    expect(deriveFulfillmentState(undefined, "Pickup Scheduled")).toBe("pending")
  })

  it("defaults to pending for unknown / empty status", () => {
    expect(deriveFulfillmentState(undefined, undefined)).toBe("pending")
    expect(deriveFulfillmentState(undefined, "")).toBe("pending")
    expect(deriveFulfillmentState(999, "Some New Status")).toBe("pending")
  })

  it("prefers the code over the text", () => {
    // delivered code wins even if text is stale/ambiguous
    expect(deriveFulfillmentState(7, "In Transit")).toBe("delivered")
  })

  it("never reads a return-to-origin parcel as progress toward the buyer", () => {
    // DTDC / Delhivery text statuses — "RTO Delivered" contains "delivered".
    expect(deriveFulfillmentState(undefined, "RTO Delivered")).toBe("pending")
    expect(deriveFulfillmentState(undefined, "RTO In Transit")).toBe("pending")
    expect(deriveFulfillmentState(undefined, "Returned to Origin")).toBe("pending")
    expect(deriveFulfillmentState(undefined, "Delivered")).toBe("delivered")
  })
})

describe("deriveFulfillmentState — DTDC pre-pickup wording (Kamala #5024)", () => {
  it.each([
    "Not Picked",
    "NOT PICKED",
    "Pickup Awaited",
    "Pickup Requested",
    "Pickup Rescheduled",
    "Pickup scheduled",
    "Undelivered",
    "Not Delivered",
  ])("%s holds the order (pending)", (text) => {
    expect(deriveFulfillmentState(undefined, text)).toBe("pending")
  })

  it("a real pickup or delivery still moves it", () => {
    expect(deriveFulfillmentState(undefined, "Picked Up")).toBe("shipped")
    expect(deriveFulfillmentState(undefined, "In Transit")).toBe("shipped")
    expect(deriveFulfillmentState(undefined, "Delivered")).toBe("delivered")
  })
})
