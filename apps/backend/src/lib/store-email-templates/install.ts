import type { MedusaContainer } from "@medusajs/framework/types"

import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates"
import { isStoreInstance } from "../instance-profile"
import {
  STORE_EMAIL_TEMPLATES,
  STORE_EMAIL_TEMPLATES_SOURCE,
  STORE_EMAIL_TEMPLATES_VERSION,
  storeTemplateHash,
  storeTemplateRow,
} from "./index"

export type InstallSkip = {
  template_key: string
  /**
   * - `present`: already installed from this version, untouched
   * - `edited`: installed from the set, then changed by the shop — never replaced
   * - `outdated`: installed from an older version and untouched; replaced only
   *   when asked (`updateUntouched`)
   * - `own`: a row the shop (or anyone) made, not from the set — never replaced
   * - `deleted`: the shop deleted this email — never reinstalled, unless the
   *   shop asks for it back (`restore`)
   */
  reason: "present" | "edited" | "outdated" | "own" | "deleted"
  version?: number | null
}

export type InstallResult =
  | { ran: false; reason: string }
  | {
      ran: true
      version: number
      created: string[]
      updated: string[]
      skipped: InstallSkip[]
    }

/** PURE — what to do with one key, given the rows that already exist for it. */
export function planStoreTemplate(
  existing: any | undefined,
  opts: { updateUntouched?: boolean } = {}
): { action: "create" } | { action: "update" } | { action: "skip"; reason: InstallSkip["reason"]; version?: number | null } {
  if (!existing) return { action: "create" }
  const meta = existing.metadata ?? {}
  if (meta.source !== STORE_EMAIL_TEMPLATES_SOURCE) return { action: "skip", reason: "own" }
  const version = typeof meta.version === "number" ? meta.version : null
  // 🔒 Never replace what the shop changed: its text no longer matches the
  // fingerprint stamped when the row was installed.
  const untouched = meta.content_hash && storeTemplateHash(existing) === meta.content_hash
  if (!untouched) return { action: "skip", reason: "edited", version }
  if (version !== null && version >= STORE_EMAIL_TEMPLATES_VERSION) {
    return { action: "skip", reason: "present", version }
  }
  return opts.updateUntouched ? { action: "update" } : { action: "skip", reason: "outdated", version }
}

/**
 * Give a dedicated store the emails it is missing (#343).
 *
 * Creates every key of the store set that has no English row yet. A row that
 * exists is left alone — edited, own, or simply present. With
 * `updateUntouched`, rows installed from an OLDER version and never edited are
 * brought up to date; edited rows are still never touched.
 *
 * A no-op anywhere but a store instance: JYT keeps its own templates.
 */
export async function installStoreEmailTemplates(
  container: MedusaContainer,
  opts: { updateUntouched?: boolean; now?: Date; restore?: string[] } = {}
): Promise<InstallResult> {
  if (!isStoreInstance()) return { ran: false, reason: "not a dedicated store instance" }

  const service: any = container.resolve(EMAIL_TEMPLATES_MODULE)
  const keys = STORE_EMAIL_TEMPLATES.map((t) => t.template_key)
  // 🔴 Deleted rows too (#3131 r2): a key with only deleted rows is one the
  // shop removed on purpose. Reading live rows only made it look missing, so
  // the 10-minute job re-created it and it started sending again.
  const rows: any[] = await service.listEmailTemplates(
    { template_key: keys, locale: "en", partner_id: null } as any,
    { take: null, withDeleted: true }
  )
  const restore = new Set(opts.restore ?? [])
  const deletedKeys = new Set<string>()
  const byKey = new Map<string, any>()
  for (const r of rows) {
    if (r.deleted_at) {
      deletedKeys.add(r.template_key)
      continue
    }
    // Prefer the row a send would use: an active one.
    const seen = byKey.get(r.template_key)
    if (!seen || (!seen.is_active && r.is_active)) byKey.set(r.template_key, r)
  }

  const created: string[] = []
  const updated: string[] = []
  const skipped: InstallSkip[] = []
  for (const t of STORE_EMAIL_TEMPLATES) {
    const existing = byKey.get(t.template_key)
    if (!existing && deletedKeys.has(t.template_key) && !restore.has(t.template_key)) {
      skipped.push({ template_key: t.template_key, reason: "deleted" })
      continue
    }
    const plan = planStoreTemplate(existing, opts)
    if (plan.action === "create") {
      await service.createEmailTemplates(storeTemplateRow(t, opts.now))
      created.push(t.template_key)
    } else if (plan.action === "update") {
      // Keeps the row's is_active: a shop that switched one off keeps it off.
      const { is_active: _keep, ...fresh } = storeTemplateRow(t, opts.now)
      await service.updateEmailTemplates({ id: existing.id, ...fresh })
      updated.push(t.template_key)
    } else {
      skipped.push({ template_key: t.template_key, reason: plan.reason, version: plan.version })
    }
  }
  return { ran: true, version: STORE_EMAIL_TEMPLATES_VERSION, created, updated, skipped }
}
