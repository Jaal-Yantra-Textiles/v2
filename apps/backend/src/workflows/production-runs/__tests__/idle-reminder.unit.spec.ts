import { bundleRemindedRecently, decideIdleReminder } from "../lib/idle-reminder"
import { makerStepsAreDone } from "../lib/finish-run-when-steps-done"

const now = new Date("2026-12-31T04:30:00Z")
const ago = (days: number, ms = 0) => new Date(now.getTime() - days * 86_400_000 + ms)
const decide = (state: any, lastMovedAt: any = ago(40)) =>
  decideIdleReminder({ reminder_count: 0, reminder_status: null, last_reminded_at: null, ...state }, { lastMovedAt, cap: 2, now })

describe("decideIdleReminder (#1232)", () => {
  it("reminds a run never reminded", () => {
    expect(decide({})).toEqual({ action: "reminded", nextCount: 1, nextStatus: "active", tellStaff: false })
  })
  it("waits 3 days, and a cron a few seconds early on day 3 still sends", () => {
    expect(decide({ reminder_count: 1, last_reminded_at: ago(2) }).action).toBe("skipped")
    expect(decide({ reminder_count: 1, last_reminded_at: ago(3) }).action).toBe("reminded")
    expect(decide({ reminder_count: 1, last_reminded_at: ago(3, 5000) }).action).toBe("reminded")
  })
  it("tells staff once at the cap and goes on", () => {
    expect(decide({ reminder_count: 2, reminder_status: "active", last_reminded_at: ago(3) })).toMatchObject({
      action: "reminded",
      nextStatus: "escalated",
      tellStaff: true,
    })
    expect(decide({ reminder_count: 3, reminder_status: "escalated", last_reminded_at: ago(3) })).toMatchObject({
      action: "reminded",
      nextCount: 4,
      nextStatus: "escalated",
      tellStaff: false,
    })
  })
  it("a run that moved gets 3 quiet days, then counts from one", () => {
    const state = { reminder_count: 6, reminder_status: "escalated", last_reminded_at: ago(8) }
    expect(decide(state, ago(1))).toMatchObject({ action: "skipped", reason: "moved_recently" })
    expect(decide(state, ago(4))).toEqual({ action: "reminded", nextCount: 1, nextStatus: "active", tellStaff: false })
  })
})

describe("bundleRemindedRecently", () => {
  it("joins today's message, waits for a sibling's earlier one, ignores old ones", () => {
    expect(bundleRemindedRecently([ago(0)], now)).toBe(false)
    expect(bundleRemindedRecently([ago(1)], now)).toBe(true)
    expect(bundleRemindedRecently([ago(3)], now)).toBe(false)
    expect(bundleRemindedRecently([null], now)).toBe(false)
  })
})

describe("makerStepsAreDone (#2274)", () => {
  const t = (id: string, status: string, done_by?: string, title = id) => ({ id, status, done_by, title })
  it("ignores JYT's step and the container task", () => {
    expect(makerStepsAreDone("r", [t("a", "completed"), t("q", "pending", "jyt"), t("c", "pending", undefined, "production-run-r")])).toBe(true)
    expect(makerStepsAreDone("r", [t("a", "completed"), t("b", "in_progress")])).toBe(false)
  })
  it("no steps is not done; only JYT steps wait for JYT", () => {
    expect(makerStepsAreDone("r", [])).toBe(false)
    expect(makerStepsAreDone("r", [t("c", "completed", undefined, "production-run-r")])).toBe(false)
    expect(makerStepsAreDone("r", [t("q", "pending", "jyt")])).toBe(false)
    expect(makerStepsAreDone("r", [t("q", "completed", "jyt")])).toBe(true)
  })
})
