import { addCalendarMonths, nextPeriodEnd, planIntervalMonths } from "../partner-plan-period"

const d = (s: string) => new Date(`${s}T10:00:00.000Z`)
const day = (x: Date) => x.toISOString().slice(0, 10)

describe("partner plan period (yearly plans)", () => {
  it("a yearly plan lasts twelve months, a monthly one one month", () => {
    expect(planIntervalMonths("yearly")).toBe(12)
    expect(planIntervalMonths("monthly")).toBe(1)
    expect(planIntervalMonths(undefined)).toBe(1)
    expect(day(nextPeriodEnd(d("2026-12-09"), "yearly"))).toBe("2027-12-09")
    expect(day(nextPeriodEnd(d("2026-12-09"), "monthly"))).toBe("2027-01-09")
  })

  it("month ends clamp instead of spilling into the next month", () => {
    expect(day(addCalendarMonths(d("2027-01-31"), 1))).toBe("2027-02-28")
    expect(day(addCalendarMonths(d("2028-01-31"), 1))).toBe("2028-02-29")
    expect(day(nextPeriodEnd(d("2028-02-29"), "yearly"))).toBe("2029-02-28")
  })

  it("keeps the time of day", () => {
    expect(nextPeriodEnd(d("2026-12-09"), "yearly").toISOString()).toBe("2027-12-09T10:00:00.000Z")
  })
})
