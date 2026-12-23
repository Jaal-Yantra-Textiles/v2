import { recordedPickup } from "../lib/inventory-shipment-actions"

/**
 * #3027 — what a shipment row hands the carrier about the pickup it already
 * has, so a carrier whose pickup call is not idempotent (Delhivery B2B) does
 * not file a second request for the same day.
 */
describe("recordedPickup", () => {
  it("is the date the carrier confirmed", () => {
    expect(recordedPickup({ pickup_scheduled_date: "2026-01-05" })).toEqual({ date: "2026-01-05" })
  })

  it("falls back to the date recorded when a pickup was last booked from here", () => {
    expect(
      recordedPickup({ pickup_scheduled_date: null, metadata: { pickup: { date: "2026-01-06", time: "14:00" } } })
    ).toEqual({ date: "2026-01-06" })
  })

  it("prefers the confirmed date over the recorded one", () => {
    expect(
      recordedPickup({ pickup_scheduled_date: "2026-01-05", metadata: { pickup: { date: "2026-01-06" } } })
    ).toEqual({ date: "2026-01-05" })
  })

  it("is nothing for a shipment that never had a pickup", () => {
    expect(recordedPickup({ pickup_scheduled_date: null, metadata: null })).toBeUndefined()
    expect(recordedPickup({ pickup_scheduled_date: "  " })).toBeUndefined()
    expect(recordedPickup({})).toBeUndefined()
    expect(recordedPickup(null)).toBeUndefined()
  })
})
