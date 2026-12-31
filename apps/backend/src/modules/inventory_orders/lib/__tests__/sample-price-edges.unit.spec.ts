import { priceJytMaterial } from "../jyt-material"
import { SAMPLE_PRICE_RULE as rule, patternCost, priceSampleJob } from "../sample-price"

/** Whole paise, a half rounded up: the sums below never go through a fraction. */
const percent = (paise: number, bps: number) => Math.floor((2 * paise * bps + 10000) / 20000)
const paise = (v: number) => Math.round(v * 100)
const price = (making: number, fabric_used: number, pattern = 1000) => priceSampleJob({ rule, making, fabric_used, pattern, gst_bps: 500 })

/** Odd amounts that do not land on half a paisa. */
const amounts = Array.from({ length: 4000 }, (_, i) => 101 + i * 37).filter((p) => p % 10 !== 5)

describe("a sample's price at odd amounts", () => {
  it("what is billed is the maker's part and JYT's part, and at most half a rupee of rounding", () => {
    for (const m of amounts) {
      const p = price(m / 100, (m * 3 + 1) / 100)
      const maker = paise(p.maker_amount)
      const jyt = paise(p.jyt_fee_amount) + paise(p.jyt_fee_gst_amount)
      expect(maker).toBe(paise(p.making_amount) + paise(p.maker_extra_amount) + paise(p.pattern_amount))
      expect(paise(p.amount)).toBe(maker + jyt + paise(p.rounding))
      expect(Math.abs(p.rounding)).toBeLessThanOrEqual(0.5)
    }
  })

  it("10% each on the stitching; the pattern is in neither, and JYT's 10% on the cloth is on the cloth's line alone", () => {
    for (const m of amounts) {
      const p = price(m / 100, 0)
      expect([paise(p.maker_extra_amount), paise(p.jyt_fee_amount)]).toEqual([percent(m, 1000), percent(m, 1000)])
      expect(price(m / 100, 0, 0).jyt_fee_amount).toBe(p.jyt_fee_amount)
      expect(price(m / 100, 500).jyt_fee_amount).toBe(p.jyt_fee_amount)
    }
    // The cloth's own line: 10% once, GST on both, on top.
    expect(priceJytMaterial({ unit_cost: 600, quantity: 3, fee_bps: 1000, gst_bps: 500 })).toEqual({ cost_amount: 1800, fee_amount: 180, gst_amount: 99, amount: 2079 })
  })

  it("a pattern given at the very moment the first was paid for is not a new one", () => {
    const made_at = "2030-01-10T00:00:00.000Z"
    expect(patternCost({ rule, given: 700, given_at: made_at, made_at })).toBe(0)
    // The same moment written in Indian time.
    expect(patternCost({ rule, given: 700, given_at: "2030-01-10T05:30:00.000+05:30", made_at })).toBe(0)
    expect(patternCost({ rule, given: 700, given_at: "2030-01-10T05:30:00.001+05:30", made_at })).toBe(700)
  })
})
