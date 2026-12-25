import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { botFamily, isDeclaredBot } from "../../../../lib/analytics-bots"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * Data Plumbing — take visits by declared crawlers out of the analytics.
 *
 * Crawlers that run the tracking script were stored as visitors. On production
 * 2026-12-26: 11,555 of 47,027 visits came from a user agent that names itself
 * as a program, 11,101 of them recorded as United States.
 *
 * ## What it removes
 *
 * 1. Every `analytics_event` whose user agent `isDeclaredBot()` accepts.
 * 2. For visitors ALL of whose visits were such (never a visitor with even one
 *    browser visit): their rows in `analytics_session`, `conversion`,
 *    `customer_journey` and `campaign_attribution`.
 *
 * 🔴 It does not guess. A bot that copies a real browser's user agent is left
 * in place; there is no stored evidence to tell it from a person.
 *
 * ## It hides, it does not destroy
 *
 * Rows are soft-deleted with ONE timestamp, reported in the summary. To undo:
 * `update <table> set deleted_at = null where deleted_at = '<that timestamp>'`.
 *
 * `analytics_daily_stats` is a stored roll-up and is NOT recomputed here.
 *
 * Idempotent: a second run finds only visits recorded since the first.
 */
export const JOB_ID = "remove-declared-bot-visits"

/** Tables keyed by visitor that are cleared for bot-only visitors. */
const VISITOR_TABLES = [
  "analytics_session",
  "conversion",
  "customer_journey",
  "campaign_attribution",
] as const

export const removeDeclaredBotVisitsJob: MaintenanceJob = {
  id: JOB_ID,
  label: "Remove visits by declared crawlers from the analytics",
  description:
    "Soft-delete analytics_event rows whose user agent names itself as a crawler or automated browser, plus the sessions, conversions and journeys of visitors who were only ever that. One timestamp marks every row so it can be undone. Does not guess at bots that pose as browsers. Daily roll-ups are not recomputed.",
  params: [],
  run: async (container, { dry_run }): Promise<MaintenanceJobResult> => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

    const agents = await pg.raw(
      `select user_agent, count(*)::int as visits
         from analytics_event
        where deleted_at is null
        group by user_agent`
    )
    const rows: Array<{ user_agent: string | null; visits: number }> = agents?.rows ?? []
    const botRows = rows.filter((r) => isDeclaredBot(r.user_agent))
    // A null user agent cannot go through `= ANY(...)`; it is matched as ''.
    const botAgents = botRows.map((r) => r.user_agent ?? "")

    const byFamily = new Map<string, number>()
    for (const r of botRows) {
      const family = botFamily(r.user_agent)
      byFamily.set(family, (byFamily.get(family) ?? 0) + Number(r.visits))
    }
    const totalVisits = botRows.reduce((n, r) => n + Number(r.visits), 0)

    const changes: MaintenanceChange[] = [...byFamily.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([family, visits]) => ({
        entity: "analytics_event",
        id: family,
        field: "deleted_at",
        before: `${visits} visits`,
        after: "removed",
        note: `user agent names itself: ${family}`,
      }))

    if (!totalVisits) {
      return {
        job_id: JOB_ID,
        dry_run,
        applied: false,
        summary: "No visit from a declared crawler is stored",
        changes,
      }
    }

    const visitorsResult = await pg.raw(
      `select visitor_id
         from analytics_event
        where deleted_at is null
        group by visitor_id
       having bool_and(coalesce(user_agent, '') = any(?))`,
      [botAgents]
    )
    const botOnlyVisitors: string[] = (visitorsResult?.rows ?? [])
      .map((r: any) => r.visitor_id)
      .filter(Boolean)

    const errors: Array<{ id: string; message: string }> = []
    const stamp = new Date()
    const perTable: string[] = []

    for (const table of VISITOR_TABLES) {
      if (!botOnlyVisitors.length) break
      try {
        const res = dry_run
          ? await pg.raw(
              `select count(*)::int as n from "${table}" where deleted_at is null and visitor_id = any(?)`,
              [botOnlyVisitors]
            )
          : await pg.raw(
              `update "${table}" set deleted_at = ? where deleted_at is null and visitor_id = any(?)`,
              [stamp, botOnlyVisitors]
            )
        const n = dry_run ? Number(res?.rows?.[0]?.n ?? 0) : Number(res?.rowCount ?? 0)
        perTable.push(`${table} ${n}`)
        if (n) {
          changes.push({
            entity: table,
            id: "bot-only visitors",
            field: "deleted_at",
            before: `${n} rows`,
            after: "removed",
            note: `rows of the ${botOnlyVisitors.length} visitors who were only ever a declared crawler`,
          })
        }
      } catch (e: any) {
        errors.push({ id: table, message: e?.message || "failed" })
      }
    }

    let removed = 0
    if (!dry_run) {
      const res = await pg.raw(
        `update analytics_event set deleted_at = ? where deleted_at is null and coalesce(user_agent, '') = any(?)`,
        [stamp, botAgents]
      )
      removed = Number(res?.rowCount ?? 0)
    }

    const bits = [
      dry_run
        ? `${totalVisits} visits from ${botOnlyVisitors.length} crawler-only visitors would be removed`
        : `${removed} visits from ${botOnlyVisitors.length} crawler-only visitors were removed`,
      perTable.length ? `also ${perTable.join(", ")}` : "",
      dry_run ? "" : `undo: set deleted_at = null where deleted_at = '${stamp.toISOString()}'`,
      errors.length ? `${errors.length} table(s) failed` : "",
    ].filter(Boolean)

    return {
      job_id: JOB_ID,
      dry_run,
      applied: !dry_run && removed > 0,
      summary: bits.join("; "),
      changes,
      ...(errors.length ? { errors } : {}),
    }
  },
}
