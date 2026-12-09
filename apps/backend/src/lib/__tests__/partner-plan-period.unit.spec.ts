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

describe("rollPaidPlanForward (#2732 postpaid)", () => {
  const { rollPaidPlanForward } = require("../partner-plan-period")

  it("starts the next period where the last one ended, not on the run day", () => {
    const r = rollPaidPlanForward({ current_period_end: "2026-12-15T00:00:00Z" }, { interval: "monthly" })
    expect(r.subscription.current_period_start.toISOString()).toBe("2026-12-15T00:00:00.000Z")
    expect(r.subscription.current_period_end.toISOString()).toBe("2027-01-15T00:00:00.000Z")
    expect(r.payment).toEqual({ period_start: r.subscription.current_period_start, period_end: r.subscription.current_period_end })
  })

  it("a yearly plan rolls a year", () => {
    const r = rollPaidPlanForward({ current_period_end: "2026-12-15T00:00:00Z" }, { interval: "yearly" })
    expect(r.subscription.current_period_end.toISOString()).toBe("2027-12-15T00:00:00.000Z")
  })
})
