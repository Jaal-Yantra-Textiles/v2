import { priceJytMaterial } from "../jyt-material"
import { paise, r2, shareOf } from "../paise"

/** Half a paisa, worked out in whole numbers only. */
const right = (p: number, bps: number) => Math.floor((p * bps * 2 + 10000) / 20000)

describe("money to the paisa", () => {
  it("rounds half a paisa up at every amount, never sometimes down", () => {
    expect(shareOf(21.35, 1000)).toBe(2.14)
    expect(r2(1.005)).toBe(1.01)
    const wrong: number[] = []
    for (let p = 1; p < 200000; p += 3) for (const bps of [500, 1000, 1500]) if (paise(shareOf(p / 100, bps)) !== right(p, bps)) wrong.push(p)
    expect(wrong).toEqual([])
  })

  it("JYT's fee and GST on a fabric line are rounded the same way", () => {
    const wrong: number[] = []
    for (let p = 5; p < 200000; p += 10) {
      const m = priceJytMaterial({ unit_cost: p / 100, quantity: 1, fee_bps: 1000, gst_bps: 500 })
      const fee = right(p, 1000)
      if (paise(m.fee_amount) !== fee || paise(m.gst_amount) !== right(p + fee, 500)) wrong.push(p)
    }
    expect(wrong).toEqual([])
  })

  it("a price times metres: 2.135 is 2.14 whatever the computer holds", () => {
    expect(priceJytMaterial({ unit_cost: 0.61, quantity: 3.5, fee_bps: 0, gst_bps: 0 }).cost_amount).toBe(2.14)
    expect(priceJytMaterial({ unit_cost: 1.15, quantity: 1.5, fee_bps: 0, gst_bps: 0 }).cost_amount).toBe(1.73)
  })
})
