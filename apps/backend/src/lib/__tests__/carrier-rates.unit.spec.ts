import {
  CarrierRateCardData,
  chargeableKg,
  freightFor,
  normaliseIndianState,
  quoteFromRateCard,
  resolveCarrierZone,
  shipmentLane,
} from "../carrier-rates"

// Made-up rates. The real contract numbers are private and never live in the
// (public) repo.
const parcel = {
  flat: [
    { upto_kg: 0.25, amount: 10 },
    { upto_kg: 0.5, amount: 20 },
  ],
  step: { kg: 0.5, amount: 5 },
  per_kg: { above_kg: 10, amount: 8 },
}

const card: CarrierRateCardData = {
  carrier: "dtdc",
  service: "priority",
  lane: "b2c",
  currency: "inr",
  volumetric_divisor: 5000,
  fuel_surcharge_percent: 20,
  zones: {
    within_city: parcel,
    within_state: parcel,
    within_zone: parcel,
    metros: parcel,
    rest_of_india: parcel,
    special_destination: parcel,
  },
  risk_surcharge: { percent: 0.2, min_amount: 50 },
}

describe("#2949 B2B lane (founder: above 10 kg is B2B)", () => {
  it("10 kg is still retail, anything above is B2B", () => {
    expect(shipmentLane(10, 10)).toBe("b2c")
    expect(shipmentLane(10.01, 10)).toBe("b2b")
    expect(shipmentLane(3, 10)).toBe("b2c")
  })

  it("chargeable weight is the higher of actual and volumetric", () => {
    // 50×40×30 / 5000 = 12 kg volumetric beats 4 kg actual → B2B.
    const kg = chargeableKg(4, [{ length_cm: 50, width_cm: 40, height_cm: 30 }], 5000)
    expect(kg).toBe(12)
    expect(shipmentLane(kg, 10)).toBe("b2b")
    expect(chargeableKg(15, [{ length_cm: 10, width_cm: 10, height_cm: 10 }], 5000)).toBe(15)
  })
})

describe("#2949 freight from the slabs", () => {
  it("flat slabs", () => {
    expect(freightFor(parcel, 0.2)).toBe(10)
    expect(freightFor(parcel, 0.25)).toBe(10)
    expect(freightFor(parcel, 0.3)).toBe(20)
  })

  it("additional 500 g steps up to the per-kg threshold", () => {
    expect(freightFor(parcel, 0.6)).toBe(25) // 20 + 1 step
    expect(freightFor(parcel, 1)).toBe(25)
    expect(freightFor(parcel, 1.01)).toBe(30)
    expect(freightFor(parcel, 10)).toBe(20 + 19 * 5)
  })

  it("above the threshold, every kg at the per-kg rate (rounded up)", () => {
    expect(freightFor(parcel, 10.2)).toBe(11 * 8)
    expect(freightFor(parcel, 12)).toBe(12 * 8)
  })

  it("'excess' mode adds only the kgs above the threshold", () => {
    const r = { ...parcel, per_kg: { above_kg: 10, amount: 8, mode: "excess" as const } }
    expect(freightFor(r, 12)).toBe(20 + 19 * 5 + 2 * 8)
  })

  it("a surface card: a minimum for the first kgs, then per kg", () => {
    const surface = { flat: [{ upto_kg: 3, amount: 30 }], per_kg: { above_kg: 3, amount: 9 } }
    expect(freightFor(surface, 2)).toBe(30)
    expect(freightFor(surface, 25)).toBe(25 * 9)
  })
})

describe("#2949 zone", () => {
  const delhi = { city: "New Delhi", province: "IN-DL" }

  it("reads states however the address spells them", () => {
    expect(normaliseIndianState("DL")).toBe("delhi")
    expect(normaliseIndianState("Jammu & Kashmir")).toBe("jammu and kashmir")
    expect(normaliseIndianState("Orissa")).toBe("odisha")
    expect(normaliseIndianState("Atlantis")).toBeNull()
  })

  it.each([
    [{ city: "Delhi", province: "Delhi" }, "within_city"],
    [{ city: "Dwarka", province: "DL" }, "within_state"],
    [{ city: "Srinagar", province: "Jammu and Kashmir" }, "special_destination"],
    [{ city: "Guwahati", province: "Assam" }, "special_destination"],
    [{ city: "Jaipur", province: "Rajasthan" }, "within_zone"],
    [{ city: "Bangalore", province: "Karnataka" }, "metros"],
    [{ city: "Mysuru", province: "Karnataka" }, "rest_of_india"],
  ])("Delhi → %o is %s", (to, zone) => {
    expect(resolveCarrierZone(delhi, to)).toEqual({ zone, assumed: false })
  })

  it("an unreadable destination state is an assumption, never silent", () => {
    expect(resolveCarrierZone(delhi, { city: "Somewhere", province: "" })).toEqual({
      zone: "rest_of_india",
      assumed: true,
    })
  })
})

describe("#2949 quote", () => {
  it("freight + fuel + owner's risk (min applies)", () => {
    const q = quoteFromRateCard(card, {
      from: { city: "Delhi", province: "DL" },
      to: { city: "Pune", province: "Maharashtra" },
      actual_kg: 1,
      declared_value: 1000,
    })
    expect(q).toMatchObject({ zone: "metros", chargeable_kg: 1, freight: 25, fuel_surcharge: 5, risk_surcharge: 50, total: 80 })
  })

  it("risk is a % of value when that is higher than the minimum", () => {
    const q = quoteFromRateCard(card, {
      from: { city: "Delhi", province: "DL" },
      to: { city: "Delhi", province: "DL" },
      actual_kg: 0.2,
      declared_value: 100000,
    })
    expect(q.risk_surcharge).toBe(200)
    expect(q.total).toBe(10 + 2 + 200)
  })

  it("refuses a zone the card has no price for", () => {
    const partial = { ...card, zones: { within_city: parcel } }
    expect(() =>
      quoteFromRateCard(partial, {
        from: { city: "Delhi", province: "DL" },
        to: { city: "Pune", province: "MH" },
        actual_kg: 1,
      })
    ).toThrow(/no price for metros/)
  })
})
