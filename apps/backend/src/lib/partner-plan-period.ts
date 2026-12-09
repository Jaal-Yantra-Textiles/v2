/**
 * How long one paid period of a partner plan lasts.
 *
 * Plans have carried `interval` (monthly | yearly) since they were modelled,
 * but every renewal path added one month regardless, so a yearly plan would
 * have lapsed after a month. Everything that moves `current_period_end` goes
 * through here.
 *
 * Months are added in calendar terms and clamped to the target month's last
 * day: 31 Jan + 1 month is 28/29 Feb, never 3 Mar (plain `setMonth` overflows).
 */
export type PlanIntervalValue = "monthly" | "yearly" | string | null | undefined

export function planIntervalMonths(interval: PlanIntervalValue): number {
  return String(interval || "").toLowerCase() === "yearly" ? 12 : 1
}

export function addCalendarMonths(from: Date, months: number): Date {
  const d = new Date(from)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, lastDay))
  return d
}

/** The end of the period that starts at `from` for a plan with this interval. */
export function nextPeriodEnd(from: Date, interval: PlanIntervalValue): Date {
  return addCalendarMonths(from, planIntervalMonths(interval))
}

/**
 * PURE — #2732 postpaid renewal. At the end of its period an active paid plan
 * moves straight into the next one (contiguous: it starts where the old one
 * ended, not on the day the job happens to run) and the renewal for that new
 * period is recorded as a pending payment for the monthly bill.
 */
export function rollPaidPlanForward(
  sub: { current_period_end: Date | string },
  plan: { interval?: PlanIntervalValue } | null | undefined
): {
  subscription: { current_period_start: Date; current_period_end: Date }
  payment: { period_start: Date; period_end: Date }
} {
  const start = new Date(sub.current_period_end)
  const end = nextPeriodEnd(start, plan?.interval)
  return {
    subscription: { current_period_start: start, current_period_end: end },
    payment: { period_start: start, period_end: end },
  }
}
