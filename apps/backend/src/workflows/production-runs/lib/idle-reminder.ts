import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import type ProductionRunService from "../../../modules/production_runs/service"
import type { ReminderState } from "../reminder-state"

/**
 * #1232 — an idle run is reminded every 3 days until it moves (founder,
 * 2026-12-29). It used to get two reminders, one note to staff, then silence
 * for as long as it sat.
 *
 * Staff are still told once, when the reminders pass the cap; the partner keeps
 * hearing after that. `escalated` therefore no longer means "stop".
 */
export const IDLE_REMINDER_INTERVAL_DAYS = 3

const DAY_MS = 86_400_000
const asDate = (v: unknown): Date | null => {
  if (!v) return null
  const d = v instanceof Date ? v : new Date(String(v))
  return Number.isFinite(d.getTime()) ? d : null
}
/**
 * Calendar days, not hours: the flow runs once a day, so a reminder sent at
 * 10:00:05 must still be due on the third day at 10:00:00.
 */
const daysBetween = (from: Date, to: Date): number =>
  Math.floor(to.getTime() / DAY_MS) - Math.floor(from.getTime() / DAY_MS)

export type IdleDecision =
  | { action: "skipped"; reason: "reminded_recently" | "moved_recently"; nextCount: number }
  | { action: "reminded"; nextCount: number; nextStatus: "active" | "escalated"; tellStaff: boolean }

/** PURE. What an idle run gets today. */
export function decideIdleReminder(
  state: Pick<ReminderState, "reminder_count" | "reminder_status" | "last_reminded_at">,
  opts: { lastMovedAt?: Date | string | null; cap: number; now?: Date; intervalDays?: number }
): IdleDecision {
  const now = opts.now ?? new Date()
  const interval = opts.intervalDays ?? IDLE_REMINDER_INTERVAL_DAYS
  const moved = asDate(opts.lastMovedAt)
  const reminded = asDate(state.last_reminded_at)
  const count = state.reminder_count ?? 0

  if (moved && daysBetween(moved, now) < interval) {
    return { action: "skipped", reason: "moved_recently", nextCount: count }
  }
  if (reminded && daysBetween(reminded, now) < interval) {
    return { action: "skipped", reason: "reminded_recently", nextCount: count }
  }

  // It moved since the last reminder and has gone quiet again: a new silence.
  const fresh = !!(moved && reminded && moved.getTime() > reminded.getTime())
  const spent = fresh ? 0 : count
  const alreadyTold = !fresh && state.reminder_status === "escalated"
  const tellStaff = !alreadyTold && spent >= opts.cap
  return {
    action: "reminded",
    nextCount: spent + 1,
    nextStatus: alreadyTold || tellStaff ? "escalated" : "active",
    tellStaff,
  }
}

/**
 * When the run last moved: started, finished, or a step ticked. Never
 * `updated_at` — the reminder itself writes the run.
 */
export async function lastMovedAt(container: any, run: any): Promise<Date | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "production_runs",
    fields: ["id", "tasks.id", "tasks.status", "tasks.completed_at"],
    filters: { id: run.id },
  })
  const times = [
    run.started_at,
    run.finished_at,
    ...((data?.[0]?.tasks ?? []) as any[]).filter(Boolean).map((t) => t.completed_at),
  ]
    .map(asDate)
    .filter((d): d is Date => !!d)
    .map((d) => d.getTime())
  return times.length ? new Date(Math.max(...times)) : null
}

/**
 * PURE. A bundle sends ONE message naming every idle design, so its designs
 * must share one rhythm: started on different days, they would otherwise add up
 * to a message a day. A sibling reminded on an earlier day inside the interval
 * holds this one back; one reminded today is the same message.
 */
export function bundleRemindedRecently(
  siblingRemindedAt: Array<Date | string | null | undefined>,
  now: Date = new Date(),
  intervalDays: number = IDLE_REMINDER_INTERVAL_DAYS
): boolean {
  return siblingRemindedAt.some((v) => {
    const at = asDate(v)
    if (!at) return false
    const days = daysBetween(at, now)
    return days > 0 && days < intervalDays
  })
}

/** When each of these runs last got an idle reminder. */
export async function idleRemindedAt(service: ProductionRunService, runIds: string[]): Promise<Date[]> {
  if (!runIds.length) return []
  const rows = await (service as any).listProductionRunReminders({ production_run_id: runIds, rule_key: "idle" })
  return (rows ?? []).map((r: any) => asDate(r.last_reminded_at)).filter(Boolean)
}
