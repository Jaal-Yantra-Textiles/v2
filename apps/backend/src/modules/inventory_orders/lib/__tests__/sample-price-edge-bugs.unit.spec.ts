/** Wrong today: fails until `r2` in ../sample-price rounds half a paisa the same way for every amount. */
import { SAMPLE_PRICE_RULE as rule, priceSampleJob } from "../sample-price"

it("10% of an amount that ends on half a paisa is always rounded up, never sometimes down", () => {
  const wrong: string[] = []
  for (let p = 5; p < 200000; p += 10) {
    const got = Math.round(priceSampleJob({ rule, making: p / 100, fabric_used: 0, pattern: 0, gst_bps: 500 }).maker_extra_amount * 100)
    const right = (p + 5) / 10
    if (got !== right) wrong.push(`${p / 100}: ${got / 100}, not ${right / 100}`)
  }
  expect({ wrong: wrong.length, like: wrong.slice(0, 3) }).toEqual({ wrong: 0, like: [] })
})
