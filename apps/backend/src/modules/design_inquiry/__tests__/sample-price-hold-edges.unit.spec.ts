import { estimateState, whyNotAcceptable } from "../lib/estimate"
import { daysIfApproved, fullPriceHolds, fullPriceUntil, fullPriceUntilOnceApproved } from "../lib/sample"

const at = (s: string) => new Date(s)

describe("the last moment of a price", () => {
  const firm_until = "2031-03-01T18:29:59.000Z"
  const r = { verdict: "can_make", submitted_at: "2031-02-15T00:00:00Z", firm_until, unit_price: 350, indicative_price: 21000 }

  it("holds at its last second, in either clock, and not a millisecond after", () => {
    // 18:29:59 UTC is 23:59:59 in India: the same moment, not another day.
    for (const now of [at(firm_until), at("2031-03-01T23:59:59.000+05:30")]) {
      expect(whyNotAcceptable(r, [r], now)).toBeNull()
      expect(fullPriceHolds({ firm_until }, now)).toBe(true)
    }
    const late = at("2031-03-02T00:00:00.000+05:30")
    expect(whyNotAcceptable(r, [r], late)).toMatch(/run out/)
    expect(estimateState(r, late)).toBe("expired")
    expect(fullPriceHolds({ firm_until }, late)).toBe(false)
  })

  it("14 days from the approval up to day 76, then what is left of the 90; never longer", () => {
    const given = at("2031-01-31T20:00:00.000Z")
    const until = fullPriceUntil(given)
    expect(until.toISOString()).toBe("2031-05-01T20:00:00.000Z")
    const day = (n: number, ms = 0) => new Date(given.getTime() + n * 86400000 + ms)
    expect(fullPriceUntilOnceApproved(until, day(0))).toEqual(day(14))
    expect(fullPriceUntilOnceApproved(until, day(76))).toEqual(until)
    expect(fullPriceUntilOnceApproved(until, day(76, 1))).toEqual(until)
    expect(fullPriceUntilOnceApproved(until, day(76, -1))).toEqual(day(90, -1))
    expect(fullPriceUntilOnceApproved(until, day(90))).toEqual(until)
    // The days are promised only while an approval really gives them.
    expect([day(0), day(76), day(76, 1), day(91)].map((now) => daysIfApproved(until, now))).toEqual([14, 14, null, null])
    expect(daysIfApproved(null, day(0))).toBeNull()
  })
})
