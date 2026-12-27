import { bucketKeys, bucketStart, conversionRate, parseRange, MAX_RANGE_DAYS } from "../partner-analytics"

describe("partner analytics helpers (#3062 slice 7)", () => {
  const now = new Date("2026-12-28T10:00:00.000Z")

  describe("parseRange", () => {
    it("defaults to the last 30 days ending now", () => {
      const r = parseRange({}, now)
      expect(r.to.toISOString()).toBe("2026-12-28T10:00:00.000Z")
      expect(r.from.toISOString()).toBe("2026-11-28T10:00:00.000Z")
    })
    it("reads a bare date as the whole day", () => {
      const r = parseRange({ from: "2026-12-01", to: "2026-12-07" }, now)
      expect(r.from.toISOString()).toBe("2026-12-01T00:00:00.000Z")
      expect(r.to.toISOString()).toBe("2026-12-07T23:59:59.999Z")
    })
    it("refuses an unreadable date, from after to, and a range over the cap", () => {
      expect(() => parseRange({ from: "yesterday" }, now)).toThrow(/not a date/)
      expect(() => parseRange({ from: "2026-12-10", to: "2026-12-01" }, now)).toThrow(/before/)
      expect(() => parseRange({ from: "2025-01-01", to: "2026-12-01" }, now)).toThrow(new RegExp(`${MAX_RANGE_DAYS} days`))
    })
    it("allows exactly the cap", () => {
      expect(() => parseRange({ from: "2026-01-01T00:00:00.000Z", to: "2027-01-02T00:00:00.000Z" }, now)).not.toThrow()
    })
  })

  describe("buckets", () => {
    it("a week starts on Monday (UTC)", () => {
      // 2026-12-27 is a Sunday → its ISO week started Monday 2026-12-21.
      expect(bucketStart(new Date("2026-12-27T23:00:00Z"), "week").toISOString().slice(0, 10)).toBe("2026-12-21")
      expect(bucketStart(new Date("2026-12-28T01:00:00Z"), "week").toISOString().slice(0, 10)).toBe("2026-12-28")
      expect(bucketStart(new Date("2026-12-27T23:00:00Z"), "day").toISOString().slice(0, 10)).toBe("2026-12-27")
    })
    it("lists every day in the range, quiet ones included", () => {
      const keys = bucketKeys(parseRange({ from: "2026-12-01", to: "2026-12-03" }, now), "day")
      expect(keys).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"])
    })
    it("lists every week touching the range", () => {
      const keys = bucketKeys(parseRange({ from: "2026-12-02", to: "2026-12-15" }, now), "week")
      expect(keys).toEqual(["2026-11-30", "2026-12-07", "2026-12-14"])
    })
  })

  it("conversion is orders / sessions as a percentage, 0 without sessions", () => {
    expect(conversionRate(1, 4)).toBe(25)
    expect(conversionRate(1, 3)).toBe(33.33)
    expect(conversionRate(3, 0)).toBe(0)
  })
})
