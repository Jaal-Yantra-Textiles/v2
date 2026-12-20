import { cardsFromDtdcContract } from "../dtdc-contract-cards"
import { freightFor } from "../carrier-rates"

// Made-up numbers in the contract file's shape (the real file is private).
const zones = ["within_city", "within_state", "within_zone", "metros", "rest_of_india", "special_destination"]
const each = (row: Record<string, number>) => Object.fromEntries(zones.map((z) => [z, row]))
const file: any = {
  carrier: "dtdc",
  contract_date: "2026-11-28",
  services: {
    priority: { volumetric_divisor_cm: 5000, rates: each({ upto_250g: 1, upto_500g: 2, addl_500g: 3, per_kg_above_10kg: 4 }) },
    premium: { volumetric_divisor_cm: 5000, rates: each({ upto_500g: 5, addl_500g: 6, per_kg_above_5kg: 7 }) },
    ground_express: { volumetric_divisor_cm: 4750, rates: each({ upto_3kg: 8, per_kg_above_3kg: 9 }) },
  },
  surcharges: { fuel: { percent: 20 } },
}

describe("#2949 DTDC contract → rate cards", () => {
  it("makes Priority + Premium (B2C) and Ground Express (B2B)", () => {
    const cards = cardsFromDtdcContract(file)
    expect(cards.map((c) => [c.service, c.lane, c.volumetric_divisor, c.fuel_surcharge_percent])).toEqual([
      ["priority", "b2c", 5000, 20],
      ["premium", "b2c", 5000, 20],
      ["ground_express", "b2b", 4750, 20],
    ])
    const ground = cards[2].zones.metros!
    expect(freightFor(ground, 2)).toBe(8)
    expect(freightFor(ground, 12)).toBe(12 * 9)
    expect(freightFor(cards[0].zones.within_city!, 0.75)).toBe(2 + 3)
  })

  it("refuses a missing number instead of pricing at 0", () => {
    const broken = JSON.parse(JSON.stringify(file))
    broken.services.priority.rates.special_destination.upto_500g = null
    expect(() => cardsFromDtdcContract(broken)).toThrow(/priority special_destination up to 500 g/)
    const noFuel = { ...file, surcharges: { fuel: {} } }
    expect(() => cardsFromDtdcContract(noFuel)).toThrow(/fuel/)
  })
})
