import { z } from "@medusajs/framework/zod"

import { themeGaps, UNDRAWN_BRAND_TOKEN_PATHS } from "../../../../lib/storefront-shell"
import { WEBSITE_MODULE } from "../../../../modules/website"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const MAX_SCAN = 2000

const paramsSchema = z.object({
  domain: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().positive().max(MAX_SCAN).optional().default(500),
})

export const REPORT_UNDRAWN_BRAND_JOB_ID = "report-undrawn-brand"

/**
 * REPORT ONLY (#3033, editors slice 1). Lists, per store, the brand settings
 * it has saved that today's storefront does not draw: every colour but
 * primary, button style, image radius, letter case, heading scale, link style
 * (the tokens marked `drawn: false` in the shell's brand catalogue).
 *
 * These are the stores whose look would change the day the storefront starts
 * drawing them, which is why the new drawing ships behind a per-store switch.
 * It writes nothing, with or without preview.
 */
export const reportUndrawnBrandJob: MaintenanceJob = {
  id: REPORT_UNDRAWN_BRAND_JOB_ID,
  label: "Report: brand settings each store saved that the storefront does not draw",
  description: `REPORT ONLY, writes nothing in either mode. Reads every website's live theme (or one, by domain) and lists per store the settings it saved that today's storefront does not draw (${UNDRAWN_BRAND_TOKEN_PATHS.join(", ")}), with the saved value. A store listed here would look different once the storefront draws these settings; a store not listed would not.`,
  params: [
    { name: "domain", type: "string", required: false, description: "Only this website domain (default: every website)" },
    { name: "limit", type: "number", required: false, description: `Max websites to read (default 500, max ${MAX_SCAN})` },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const { domain, limit } = paramsSchema.parse(params ?? {})
    const websites: any[] = await (container.resolve(WEBSITE_MODULE) as any).listWebsites(
      domain ? { domain } : {},
      { take: limit, order: { created_at: "ASC" } }
    )

    const changes: MaintenanceChange[] = []
    const perToken: Record<string, number> = {}
    let affected = 0
    for (const website of websites) {
      // `website.theme` is what the storefront reads: for a store on the
      // shell it is what the live version wrote, so one read covers both.
      const gaps = themeGaps(website.theme || website.metadata?.theme || {})
      if (!gaps.length) continue
      affected++
      for (const gap of gaps) {
        perToken[gap.token] = (perToken[gap.token] ?? 0) + 1
        changes.push({
          entity: "website",
          id: website.id,
          field: gap.token,
          before: gap.value,
          note: `${website.domain}: ${gap.token} = ${JSON.stringify(gap.value)} is saved but not drawn`,
        })
      }
    }

    const byToken = Object.entries(perToken)
      .sort((a, b) => b[1] - a[1])
      .map(([token, n]) => `${token} ${n}`)
      .join(", ")

    return {
      job_id: REPORT_UNDRAWN_BRAND_JOB_ID,
      dry_run,
      applied: false,
      summary: `${websites.length} website(s) read, nothing written: ${affected} have settings saved but not drawn, ${
        websites.length - affected
      } would look the same${byToken ? ` (stores per setting: ${byToken})` : ""}`,
      changes,
    }
  },
}
