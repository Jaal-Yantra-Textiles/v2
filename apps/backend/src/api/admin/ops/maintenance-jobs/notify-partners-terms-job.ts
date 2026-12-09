import { z } from "@medusajs/framework/zod"

import { notifyPartnersOfTerms } from "../../../../lib/partner-terms-notice"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const paramsSchema = z.object({
  partner_ids: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) =>
      (Array.isArray(v) ? v : String(v ?? "").split(","))
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  include_inactive: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => v === true || v === "true"),
})

/**
 * #2732 — email partners who still owe a terms acceptance (seller and maker
 * terms; "Making and supplying for JYT" for partners JYT sends work to), with
 * a link to Settings → Terms in the partner portal. Once per document version.
 */
export const notifyPartnersTermsJob: MaintenanceJob = {
  id: "notify-partners-terms",
  label: "Email partners the terms to accept",
  description:
    "Emails every partner who has not yet accepted the current seller and maker terms, and (for partners JYT sends work to: inventory orders or production runs) the terms for making and supplying for JYT. The email links to Settings → Terms in the partner portal. Each document version is mailed once per partner (re-runs skip). Inactive partners are skipped unless include_inactive. PREVIEW FIRST: preview lists every partner, what they owe and the addresses; apply sends real emails.",
  params: [
    { name: "partner_ids", type: "string", required: false, description: "Comma-separated partner ids (default: every partner)" },
    { name: "include_inactive", type: "boolean", required: false, description: "Also mail partners whose status is inactive" },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const p = paramsSchema.parse(params ?? {})
    const rows = await notifyPartnersOfTerms(container, {
      dryRun: dry_run,
      partnerIds: p.partner_ids,
      includeInactive: p.include_inactive,
    })
    const changes: MaintenanceChange[] = rows
      .filter((r) => r.action !== "skipped" || r.reason !== "nothing to accept")
      .map((r) => ({
        entity: "partner",
        id: r.partner_id,
        field: `${r.partner_name ?? r.partner_id} · terms email`,
        before: null,
        after: { docs: r.docs, to: r.to },
        note: [r.action, r.reason].filter(Boolean).join(": "),
      }))
    const n = (a: string) => rows.filter((r) => r.action === a).length
    return {
      job_id: "notify-partners-terms",
      dry_run,
      applied: !dry_run && n("sent") > 0,
      summary: `${dry_run ? `Would email ${n("would_send")}` : `Emailed ${n("sent")}`} partner(s); ${rows.filter((r) => r.reason === "nothing to accept").length} owe nothing; ${rows.filter((r) => r.reason === "already mailed").length} already mailed; ${rows.filter((r) => r.reason === "no admin email").length} without an email; ${rows.filter((r) => r.reason?.startsWith("suppressed")).length} suppressed (bounced before, not sent); ${n("error")} error(s)`,
      changes,
      errors: rows.filter((r) => r.action === "error").map((r) => ({ id: r.partner_id, message: r.reason || "error" })),
    }
  },
}
