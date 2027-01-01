/**
 * How far ahead a scheduled job may sit.
 *
 * Medusa's in-memory workflow engine (local dev, the test runner, any box
 * without Redis) holds a job with one `setTimeout(delay until the next run)`.
 * Node keeps a timer delay in a signed 32-bit integer: anything above
 * 2,147,483,647 ms (24.8 days) is cut to 1 ms with a `TimeoutOverflowWarning`.
 * A job whose next run is further away than that fires at once, asks for the
 * run after, which is further still, and fires again: a tight loop that runs
 * the job for real each time.
 *
 * So a job that should run monthly is scheduled DAILY and leaves early on the
 * other days (`isFirstOfMonthUtc`).
 */
export const MAX_TIMER_DELAY_MS = 2 ** 31 - 1

/** True on the 1st of the month, by the UTC calendar (the one job schedules use). */
export function isFirstOfMonthUtc(now: Date): boolean {
  return now.getUTCDate() === 1
}

type Field = { any: boolean; values: Set<number> }

function parseField(raw: string, min: number, max: number): Field {
  const values = new Set<number>()
  for (const part of raw.split(",")) {
    const [range, stepRaw] = part.split("/")
    const step = stepRaw === undefined ? 1 : Number(stepRaw)
    let from = min
    let to = max
    if (range !== "*") {
      const [a, b] = range.split("-")
      from = Number(a)
      to = b === undefined ? (stepRaw === undefined ? from : max) : Number(b)
    }
    if (![from, to, step].every(Number.isInteger) || step < 1 || from < min || to > max || from > to) {
      throw new Error(`Unsupported cron field "${raw}"`)
    }
    for (let v = from; v <= to; v += step) values.add(v)
  }
  return { any: raw === "*", values }
}

/**
 * A plain five-field cron (minute hour day-of-month month day-of-week) with
 * numbers, `*`, lists, ranges and steps, read in UTC. Names ("MON", "JAN") and
 * a seconds field are refused, so a schedule this cannot read fails loudly.
 */
export function parseCron(cron: string): (at: Date) => boolean {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5) throw new Error(`Expected a five-field cron, got "${cron}"`)
  const minute = parseField(parts[0], 0, 59)
  const hour = parseField(parts[1], 0, 23)
  const dayOfMonth = parseField(parts[2], 1, 31)
  const month = parseField(parts[3], 1, 12)
  const dayOfWeek = parseField(parts[4], 0, 7)
  if (dayOfWeek.values.has(7)) dayOfWeek.values.add(0)

  return (at: Date) => {
    if (!minute.values.has(at.getUTCMinutes())) return false
    if (!hour.values.has(at.getUTCHours())) return false
    if (!month.values.has(at.getUTCMonth() + 1)) return false
    const dom = dayOfMonth.values.has(at.getUTCDate())
    const dow = dayOfWeek.values.has(at.getUTCDay())
    // Cron's rule: when both day fields are restricted, either one matching is enough.
    if (!dayOfMonth.any && !dayOfWeek.any) return dom || dow
    return dom && dow
  }
}

const MINUTE_MS = 60_000

/**
 * Milliseconds from `from` to the schedule's next run strictly after it, or
 * `null` when there is none within `horizonDays`.
 */
export function nextRunDelayMs(cron: string, from: Date, horizonDays = 400): number | null {
  const matches = parseCron(cron)
  const first = Math.floor(from.getTime() / MINUTE_MS) * MINUTE_MS + MINUTE_MS
  const end = from.getTime() + horizonDays * 24 * 60 * MINUTE_MS
  for (let t = first; t <= end; t += MINUTE_MS) {
    if (matches(new Date(t))) return t - from.getTime()
  }
  return null
}
