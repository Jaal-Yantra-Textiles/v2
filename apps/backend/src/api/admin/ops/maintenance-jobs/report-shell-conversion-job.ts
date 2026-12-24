import { z } from "@medusajs/framework/zod"

import { shellConversionReport } from "../../../../lib/storefront-shell-store/pure"
import { WEBSITE_MODULE } from "../../../../modules/website"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const MAX_SCAN = 2000

const paramsSchema = z.object({
  domain: z.string().trim().min(1).optional(),
  limit: z.coerce.number().int().positive().max(MAX_SCAN).optional().default(500),
})

export const REPORT_SHELL_CONVERSION_JOB_ID = "report-shell-conversion"

/**
 * REPORT ONLY (#3033). Converts every website's stored theme into a store
 * shell IN MEMORY and lists, per store, what the conversion would drop or
 * rewrite and whether the shell reads back as exactly the same theme.
 *
 * It writes nothing, with or without preview: there is no apply mode. It
 * exists so that no store is moved to the shell before someone has read what
 * would change for it.
 */
export const reportShellConversionJob: MaintenanceJob = {
  id: REPORT_SHELL_CONVERSION_JOB_ID,
  label: "Report: what converting each store's theme to a shell would change",
  description:
    "REPORT ONLY, writes nothing in either mode. Reads every website's theme (or one, by domain), converts it to a store shell in memory and lists per store: values that would be dropped or rewritten (with the reason), theme keys that would read back differently, and stores whose theme is not a valid shell. A store with no line keeps every stored value (settings it left out may be written out at today's default; the summary counts those). Stores already on the shell are listed as such and skipped.",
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
    let exact = 0
    let defaultsOnly = 0
    let onShell = 0
    let invalid = 0
    for (const website of websites) {
      if (typeof website.published_shell_version === "number") {
        onShell++
        changes.push({
          entity: "website",
          id: website.id,
          note: `${website.domain}: already on the shell (live version ${website.published_shell_version}); not converted again`,
        })
        continue
      }
      const report = shellConversionReport(website.theme || website.metadata?.theme || {})
      if (!report.valid) {
        invalid++
        changes.push({
          entity: "website",
          id: website.id,
          note: `${website.domain}: NOT a valid shell: ${report.errors
            .slice(0, 3)
            .map((e) => `${e.path}: ${e.message}`)
            .join("; ")}`,
        })
        continue
      }
      if (report.round_trip_exact && !report.notes.length) {
        exact++
        if (report.defaults_written.length) defaultsOnly++
        continue
      }
      for (const note of report.notes) {
        changes.push({
          entity: "website",
          id: website.id,
          field: note.path,
          note: `${website.domain}: would be ${note.action}: ${note.reason}`,
        })
      }
      for (const key of report.changed_keys) {
        changes.push({
          entity: "website",
          id: website.id,
          field: key,
          note: `${website.domain}: theme key "${key}" would read back differently`,
        })
      }
    }

    return {
      job_id: REPORT_SHELL_CONVERSION_JOB_ID,
      dry_run,
      // Nothing is ever written, so nothing is ever applied.
      applied: false,
      summary: `${websites.length} website(s) read, nothing written: ${exact} convert exactly (${defaultsOnly} of them only gain settings written out at today's default), ${
        websites.length - exact - onShell - invalid
      } with drops or rewrites, ${invalid} not valid as a shell, ${onShell} already on the shell`,
      changes,
    }
  },
}
