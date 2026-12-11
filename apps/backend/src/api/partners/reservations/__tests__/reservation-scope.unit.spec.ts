jest.mock("../../helpers", () => ({}))
jest.mock("../../lib/partner-home-location", () => ({}))

import { mergedReservationLocation, reservationLocationAllowed } from "../reservation-scope"

describe("partner reservation scope", () => {
  const allowed = new Set(["sloc_mine", "sloc_home"])

  it("allows only the partner's locations", () => {
    expect(reservationLocationAllowed("sloc_mine", allowed)).toBe(true)
    expect(reservationLocationAllowed("sloc_home", allowed)).toBe(true)
    expect(reservationLocationAllowed("sloc_jyt", allowed)).toBe(false)
  })

  it("fails closed with no locations or no location id", () => {
    expect(reservationLocationAllowed("sloc_mine", new Set())).toBe(false)
    expect(reservationLocationAllowed(undefined, allowed)).toBe(false)
    expect(reservationLocationAllowed("", allowed)).toBe(false)
  })

  it("checks the location the reservation ends up at after an update", () => {
    expect(mergedReservationLocation({ location_id: "sloc_mine" }, {})).toBe("sloc_mine")
    expect(mergedReservationLocation({ location_id: "sloc_mine" }, { location_id: "sloc_jyt" })).toBe("sloc_jyt")
    expect(mergedReservationLocation({ location_id: "sloc_mine" }, { location_id: null })).toBe("sloc_mine")
    expect(mergedReservationLocation(null, undefined)).toBeNull()
  })
})
