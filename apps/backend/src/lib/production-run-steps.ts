/**
 * The steps a production run gets when nobody picked any (founder 2026-12-28:
 * "1 default tasks and let the partner scoped task templates…").
 *
 * Admin dispatch has always asked an operator for templates. Runs made by the
 * producer flow (a maker's estimate job) and a partner's own runs skipped that,
 * so they had no steps at all. Now the producer picks the steps when the job is
 * sent, pre-filled from here; no pick means these.
 *
 * Typed config, never metadata. A step names a JYT template by name within the
 * Production category.
 */

export type RunStepKind = "stitching" | "embroidery" | "weaving" | "dyeing" | "printing" | "painting" | "other"

export type DefaultStep = {
  /** The JYT template's name. */
  names: string[]
  /**
   * The category it must be in. Every default is a Production step: prod also
   * has Pre Production rows with the same names (e.g. "Stitching"), and those
   * are never picked.
   */
  category?: string
}

const P = (name: string): DefaultStep => ({ names: [name], category: "Production" })
const FINISHING = P("Finishing")
const QUALITY_CHECK = P("Quality Check")

/** Founder-approved 2026-12-28 (handwoven textiles). */
export const DEFAULT_RUN_STEPS: Record<RunStepKind, DefaultStep[]> = {
  stitching: [P("Pattern Cutting"), P("Stitching"), FINISHING, QUALITY_CHECK],
  embroidery: [P("Embroidery"), FINISHING, QUALITY_CHECK],
  weaving: [P("Yarn Preparation"), P("Handloom Weaving"), FINISHING, QUALITY_CHECK],
  dyeing: [P("Dyeing"), QUALITY_CHECK],
  printing: [P("Block Printing"), FINISHING, QUALITY_CHECK],
  painting: [P("Painting"), FINISHING, QUALITY_CHECK],
  other: [QUALITY_CHECK],
}

/** The kind of work from a technique slug ("hand_embroidery", "block_print"…). Unknown is "other" (Quality Check only). */
export function runStepKindForTechnique(technique: string | null | undefined): RunStepKind {
  const t = String(technique ?? "").toLowerCase()
  if (!t) return "other"
  if (t.includes("embroider")) return "embroidery"
  if (t.includes("weav") || t.includes("loom")) return "weaving"
  if (t.includes("dye")) return "dyeing"
  if (t.includes("print")) return "printing"
  if (t.includes("paint")) return "painting"
  if (t.includes("stitch") || t.includes("tailor") || t.includes("sew") || t.includes("garment")) return "stitching"
  return "other"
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
      // A step with a category takes ONLY that category's row — never a
      // same-named row elsewhere (prod's Pre Production "Stitching").
      found = step.category
        ? same.find((r) => r.category?.name === step.category)
        : same.length === 1
          ? same[0]
          : undefined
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
