/**
 * The steps a production run gets when nobody picked any (founder 2026-12-28:
 * "1 default tasks and let the partner scoped task templates…").
 *
 * Admin dispatch has always asked an operator for templates. Runs made by the
 * producer flow (a maker's estimate job) and a partner's own runs skipped that,
 * so they had no steps at all. Now the producer picks the steps when the job is
 * sent, pre-filled from here; no pick means these.
 *
 * Typed config, never metadata. A step names a JYT template by name and, where
 * a name is in more than one category on prod ("Stitching" is in both Pre
 * Production and Production), by the category that is meant.
 */

export type RunStepKind = "stitching" | "embroidery" | "printing"

export type DefaultStep = {
  /** Template names to try, first match wins (prod names differ a little). */
  names: string[]
  /** Prefer this category when a name is in more than one. */
  category?: string
}

const QUALITY_CHECK: DefaultStep = { names: ["Quality Check"], category: "Production" }

export const DEFAULT_RUN_STEPS: Record<RunStepKind, DefaultStep[]> = {
  stitching: [
    { names: ["Pattern Cutting"], category: "Production" },
    { names: ["Stitching"], category: "Production" },
    QUALITY_CHECK,
  ],
  embroidery: [{ names: ["Embroidery", "Embroidery and Painting"] }, QUALITY_CHECK],
  printing: [{ names: ["Block Printing"], category: "Production" }, QUALITY_CHECK],
}

/** The kind of work from a technique slug ("hand_embroidery", "block_print"…). Stitching when unsure. */
export function runStepKindForTechnique(technique: string | null | undefined): RunStepKind {
  const t = String(technique ?? "").toLowerCase()
  if (t.includes("embroider")) return "embroidery"
  if (t.includes("print")) return "printing"
  return "stitching"
}

export type TemplateRow = {
  id: string
  name: string
  owner_partner_id?: string | null
  category?: { name?: string | null } | null
}

/**
 * Pick JYT's own templates for a kind. A step whose template is not on this
 * server is left out rather than failing: a paid job must still reach the
 * maker. Partner-owned rows are never defaults.
 */
export function pickDefaultTemplates(kind: RunStepKind, rows: TemplateRow[]): TemplateRow[] {
  const globals = rows.filter((r) => !r.owner_partner_id)
  const out: TemplateRow[] = []
  for (const step of DEFAULT_RUN_STEPS[kind]) {
    let found: TemplateRow | undefined
    for (const name of step.names) {
      const same = globals.filter((r) => r.name === name)
      if (!same.length) continue
      found =
        (step.category ? same.find((r) => r.category?.name === step.category) : undefined) ??
        (same.length === 1 ? same[0] : undefined)
      if (found) break
    }
    if (found && !out.some((o) => o.id === found!.id)) out.push(found)
  }
  return out
}

/** Every default template name, for one query. */
export function allDefaultStepNames(): string[] {
  return Array.from(new Set(Object.values(DEFAULT_RUN_STEPS).flatMap((s) => s.flatMap((d) => d.names))))
}

/**
 * Whether a partner may use a template: JYT's own, or their own. Never another
 * partner's. The one scoping rule — every path goes through it.
 */
export function partnerMayUseTemplate(partnerId: string, row: { owner_partner_id?: string | null }): boolean {
  return !row.owner_partner_id || row.owner_partner_id === partnerId
}
