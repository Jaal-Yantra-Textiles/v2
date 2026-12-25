import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * Data Plumbing — clear the "page not found" flag the tracker set by mistake.
 *
 * Until #3070 the tracking script decided a page was a 404 by searching
 * `document.body.textContent` for "page not found". A Next.js storefront page
 * carries its not-found screen inside an inline script on EVERY page, so every
 * storefront pageview was stored with `is_404 = true`. On production
 * 2026-12-26: 13,758 of 16,468 pageviews, and all 6,730 of the last 30 days on
 * the cicilabel shops.
 *
 * ⚠️ The flag cannot be repaired row by row: nothing stored says which of those
 * visits really landed on an error page. This job clears it on every visit
 * before `before`, which also clears the few genuine ones. A flag that is true
 * on every row already told nobody anything.
 *
 * It changes `is_404` and nothing else. No visit is added or removed.
 *
 * Idempotent: a second run finds no flagged row before the cutoff.
 */
const paramsSchema = z.object({
  /**
   * Clear flags on visits before this moment. Set it to when the fixed tracker
   * went live, so correct flags written after that survive.
   */
  before: z.string().datetime({ offset: true }).optional(),
})

export const JOB_ID = "clear-false-page-not-found-flags"

export const clearFalsePageNotFoundFlagsJob: MaintenanceJob = {
  id: JOB_ID,
  label: "Clear the 'page not found' flag the tracker set on working pages",
  description:
    "The tracking script marked every storefront pageview as a 404 until #3070. Clears analytics_event.is_404 on visits before `before` (default: now). Also clears the few genuine ones, since nothing stored tells them apart. Changes that one flag only.",
  params: [
    {
      name: "before",
      type: "string",
      required: false,
      description:
        "ISO date-time. Only visits before it are cleared. Use the moment the fixed tracker went live. Omit for now.",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params ?? {})
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const before = parsed.data.before ? new Date(parsed.data.before) : new Date()
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

    const counted = await pg.raw(
      `select website_id, count(*)::int as flagged
         from analytics_event
        where is_404 = true and deleted_at is null and "timestamp" < ?
        group by website_id
        order by 2 desc`,
      [before]
    )
    const perWebsite: Array<{ website_id: string; flagged: number }> = counted?.rows ?? []
    const total = perWebsite.reduce((n, r) => n + Number(r.flagged), 0)

    const changes: MaintenanceChange[] = perWebsite.map((r) => ({
      entity: "analytics_event",
      id: r.website_id,
      field: "is_404",
      before: `true on ${r.flagged} visits`,
      after: "false",
      note: `website ${r.website_id}: ${r.flagged} visits before ${before.toISOString()} carry the flag`,
    }))

    let cleared = 0
    if (!dry_run && total > 0) {
      const updated = await pg.raw(
        `update analytics_event
            set is_404 = false, updated_at = now()
          where is_404 = true and deleted_at is null and "timestamp" < ?`,
        [before]
      )
      cleared = Number(updated?.rowCount ?? 0)
    }

    return {
      job_id: JOB_ID,
      dry_run,
      applied: !dry_run && cleared > 0,
      summary: dry_run
        ? `${total} visits across ${perWebsite.length} websites would have the flag cleared (before ${before.toISOString()})`
        : `${cleared} visits across ${perWebsite.length} websites had the flag cleared (before ${before.toISOString()})`,
      changes,
    }
  },
}
