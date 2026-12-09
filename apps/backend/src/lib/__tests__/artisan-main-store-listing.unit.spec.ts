import {
  internationalCountries,
  internationalPrices,
  regionCurrencies,
  roundShippingPrice,
} from "../artisan-main-store-listing"

/**
 * #859 + #2732 — Le Ciricotte (Italy) on the main store: €18 inside Italy,
 * €35 everywhere else, ₹3,200 fixed for India (founder 2026-12-08), other
 * currencies converted from €35 and rounded up.
 */
const regions = [
  { currency_code: "inr", countries: [{ iso_2: "in" }] },
  { currency_code: "eur", countries: [{ iso_2: "it" }, { iso_2: "fr" }, { iso_2: "DE" }] },
  { currency_code: "usd", countries: [{ iso_2: "us" }] },
  { currency_code: "usd", countries: [{ iso_2: "br" }] },
  { currency_code: "gbp", countries: [{ iso_2: "gb" }] },
]

describe("artisan main-store listing (pure)", () => {
  it("international = every country the store sells to except her own", () => {
    expect(internationalCountries(regions, "IT")).toEqual(["br", "de", "fr", "gb", "in", "us"])
  })

  it("one price per region currency: home as given, overrides fixed, the rest converted up", async () => {
    const rate = async (from: string, to: string) => ({ "eur>usd": 1.08, "eur>gbp": 0.851 } as any)[`${from}>${to}`]
    const prices = await internationalPrices(regionCurrencies(regions), "eur", 35, { inr: 3200 }, rate)
    expect(prices).toEqual([
      { currency_code: "eur", amount: 35 },
      { currency_code: "gbp", amount: 30 }, // 29.785 → 30
      { currency_code: "inr", amount: 3200 },
      { currency_code: "usd", amount: 38 }, // 37.8 → 38
    ])
  })

  it("rounds big currencies to friendly steps", () => {
    expect(roundShippingPrice(37.2)).toBe(38)
    expect(roundShippingPrice(3156)).toBe(3160)
    expect(roundShippingPrice(612345)).toBe(612400)
    expect(roundShippingPrice(0)).toBe(0)
  })
})
