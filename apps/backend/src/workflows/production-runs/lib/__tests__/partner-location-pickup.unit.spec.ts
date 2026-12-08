import {
  homeLocationCandidates,
  isPickupOnlyLocation,
  pickPartnerLocation,
} from "../partner-location"

/**
 * #2818 — a pickup-only address never competes with the partner's home
 * warehouse. Before this, a second linked location made `pickPartnerLocation`
 * refuse (correctly) and every run the partner completed failed to bank.
 */
describe("pickup-only partner locations (#2818)", () => {
  const home = { id: "sloc_home", metadata: null }
  const pickup = { id: "sloc_pickup", metadata: { partner_location_role: "pickup" } }

  it("recognises a pickup-only location by its role", () => {
    expect(isPickupOnlyLocation(pickup)).toBe(true)
    expect(isPickupOnlyLocation(home)).toBe(false)
    expect(isPickupOnlyLocation({ metadata: { partner_location_role: "home" } })).toBe(false)
    expect(isPickupOnlyLocation(null)).toBe(false)
  })

  it("home + pickup resolves to the home warehouse", () => {
    expect(pickPartnerLocation(homeLocationCandidates([home, pickup]))).toEqual({ id: "sloc_home" })
  })

  it("two home warehouses are still ambiguous", () => {
    expect(
      pickPartnerLocation(homeLocationCandidates([home, { id: "sloc_home2", metadata: {} }, pickup]))
    ).toBeNull()
  })

  it("only pickup addresses means no home warehouse", () => {
    expect(homeLocationCandidates([pickup])).toEqual([])
  })
})
