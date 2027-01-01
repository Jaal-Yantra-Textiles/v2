import fs from "fs"
import path from "path"

import { MAX_TIMER_DELAY_MS, isFirstOfMonthUtc, nextRunDelayMs, parseCron } from "../../lib/job-schedule"

/**
 * On 1 Jan 2027 every CI run with integration specs ran for three hours and
 * was killed. The monthly partner-bills job ("30 3 1 * *") had just run, so its
 * next run was 31 days away. The in-memory workflow engine holds a job with one
 * `setTimeout(delay)`; Node cuts a delay above 2^31-1 ms (24.8 days) to 1 ms.
 * The job fired at once, then again for the month after, and so on without
 * end, each time billing for real against a database the tests were using.
 *
 * These cases pin the date, and they hold every job in `src/jobs` to the rule
 * that keeps it from coming back: no job may sit further ahead than one timer.
 */

const JOBS_DIR = path.resolve(__dirname, "..")

function jobFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === "__tests__" ? [] : jobFiles(full)
    return /\.ts$/.test(e.name) && !/\.spec\.ts$/.test(e.name) ? [full] : []
  })
}

/** The static `schedule: "<cron>"` of each job file (its exported config). */
function staticSchedules(): { file: string; cron: string }[] {
  const out: { file: string; cron: string }[] = []
  for (const file of jobFiles(JOBS_DIR)) {
    const src = fs.readFileSync(file, "utf8")
    for (const m of src.matchAll(/^\s*schedule:\s*["'`]([^"'`]+)["'`]/gm)) {
      out.push({ file: path.relative(JOBS_DIR, file), cron: m[1] })
    }
  }
  return out
}

/** The longest wait between two runs of a schedule, over 14 months from 1 Jan 2027. */
function longestGapMs(cron: string): number {
  const matches = parseCron(cron)
  const start = Date.UTC(2027, 0, 1)
  const end = Date.UTC(2028, 2, 1)
  let last = start
  let longest = 0
  for (let t = start; t <= end; t += 60_000) {
    if (!matches(new Date(t))) continue
    longest = Math.max(longest, t - last)
    last = t
  }
  return Math.max(longest, end - last)
}

const JUST_AFTER_THE_RUN_ON_1_JAN = new Date("2027-01-01T03:30:01.000Z")

describe("scheduled jobs stay within one Node timer", () => {
  it("reads the fault: a monthly schedule on 1 Jan 2027 is 31 days away, past the limit", () => {
    const delay = nextRunDelayMs("30 3 1 * *", JUST_AFTER_THE_RUN_ON_1_JAN)
    expect(delay).toBe(Date.UTC(2027, 1, 1, 3, 30) - JUST_AFTER_THE_RUN_ON_1_JAN.getTime())
    expect(delay!).toBeGreaterThan(MAX_TIMER_DELAY_MS)
  })

  it("the partner-bills job's next run on 1 Jan 2027 fits in a timer", () => {
    const { config } = jest.requireActual("../generate-partner-bills")
    const delay = nextRunDelayMs(config.schedule, JUST_AFTER_THE_RUN_ON_1_JAN)
    expect(delay).not.toBeNull()
    expect(delay!).toBeLessThanOrEqual(MAX_TIMER_DELAY_MS)
  })

  it("finds the job files it is guarding", () => {
    const found = staticSchedules()
    expect(found.length).toBeGreaterThan(40)
    expect(found.map((f) => f.file)).toContain("generate-partner-bills.ts")
  })

  it("no job in src/jobs ever waits longer than a timer can hold", () => {
    const gapByCron = new Map<string, number>()
    const tooFar = staticSchedules()
      .filter(({ cron }) => {
        if (!gapByCron.has(cron)) gapByCron.set(cron, longestGapMs(cron))
        return gapByCron.get(cron)! > MAX_TIMER_DELAY_MS
      })
      .map(({ file, cron }) => `${file}: "${cron}" waits ${Math.round(gapByCron.get(cron)! / 86_400_000)} days`)
    // Fix: schedule it daily and leave early on the other days (isFirstOfMonthUtc).
    expect(tooFar).toEqual([])
  })
})

jest.mock("../../lib/partner-bill-run", () => ({
  runPartnerBills: jest.fn(async () => ({
    period: { start: "2026-12-01T00:00:00.000Z", end: "2027-01-01T00:00:00.000Z" },
    rows: [],
  })),
}))
jest.mock("../../lib/partner-bill-payment", () => ({ mailPartnerBill: jest.fn() }))

describe("partner bills: scheduled daily, works only on the 1st", () => {
  const { runPartnerBills } = jest.requireMock("../../lib/partner-bill-run")
  const job = jest.requireActual("../generate-partner-bills").default
  const container = () => {
    const log = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
    return { resolve: jest.fn().mockReturnValue(log) } as any
  }

  beforeEach(() => {
    runPartnerBills.mockClear()
    jest.useFakeTimers()
  })
  afterEach(() => jest.useRealTimers())

  it("bills on 1 Jan 2027 at 09:00 IST", async () => {
    jest.setSystemTime(new Date("2027-01-01T03:30:00.000Z"))
    await job(container())
    expect(runPartnerBills).toHaveBeenCalledTimes(1)
    expect(runPartnerBills.mock.calls[0][1]).toEqual({ dryRun: false })
  })

  it.each(["2027-01-02T03:30:00.000Z", "2027-01-31T03:30:00.000Z", "2027-02-28T03:30:00.000Z"])(
    "does nothing on %s",
    async (day) => {
      jest.setSystemTime(new Date(day))
      await job(container())
      expect(runPartnerBills).not.toHaveBeenCalled()
    }
  )

  it("knows the 1st by the UTC calendar", () => {
    expect(isFirstOfMonthUtc(new Date("2027-01-01T00:00:00.000Z"))).toBe(true)
    expect(isFirstOfMonthUtc(new Date("2027-02-01T03:30:00.000Z"))).toBe(true)
    expect(isFirstOfMonthUtc(new Date("2026-12-31T23:59:59.999Z"))).toBe(false)
  })
})

describe("the cron reader", () => {
  const at = (iso: string) => new Date(iso)

  it("reads steps, ranges, lists and both day fields", () => {
    expect(parseCron("*/15 * * * *")(at("2027-01-01T10:45:00Z"))).toBe(true)
    expect(parseCron("*/15 * * * *")(at("2027-01-01T10:50:00Z"))).toBe(false)
    expect(parseCron("0 9-17 * * 1-5")(at("2027-01-04T09:00:00Z"))).toBe(true) // a Monday
    expect(parseCron("0 9-17 * * 1-5")(at("2027-01-03T09:00:00Z"))).toBe(false) // a Sunday
    expect(parseCron("0 0 * * 7")(at("2027-01-03T00:00:00Z"))).toBe(true) // 7 is Sunday too
    expect(parseCron("0 0 1,15 * 1")(at("2027-01-15T00:00:00Z"))).toBe(true) // either day field
    expect(parseCron("0 0 1,15 * 1")(at("2027-01-05T00:00:00Z"))).toBe(false)
  })

  it("refuses what it cannot read, so a new schedule cannot slip past the guard", () => {
    expect(() => parseCron("0 0 * * MON")).toThrow()
    expect(() => parseCron("0 30 3 1 * *")).toThrow()
    expect(() => parseCron("61 * * * *")).toThrow()
  })

  it("gives the wait to the next run", () => {
    expect(nextRunDelayMs("30 3 * * *", JUST_AFTER_THE_RUN_ON_1_JAN)).toBe(24 * 3600_000 - 1000)
    expect(nextRunDelayMs("0 0 30 2 *", JUST_AFTER_THE_RUN_ON_1_JAN)).toBeNull()
  })
})
