import type { PartnerTaskTemplate } from "../hooks/api/partner-task-templates"

/**
 * The steps a run gets, as the picker shows them. JYT's own check is added
 * last by the server on every run, so it is shown but never picked or sent.
 */
export type RunSteps = {
  /** The steps in order, without JYT's check. */
  steps: PartnerTaskTemplate[]
  /** JYT's check, always last. Null when this server has none. */
  jytCheck: PartnerTaskTemplate | null
}

const isJytCheck = (t: PartnerTaskTemplate) => t.done_by === "jyt"

/** `picked` null means untouched: the defaults. Ids that no longer exist are left out. */
export const resolveRunSteps = (
  templates: PartnerTaskTemplate[],
  defaultIds: string[],
  picked: string[] | null
): RunSteps => {
  const byId = new Map(templates.map((t) => [t.id, t]))
  const of = (ids: string[]) => ids.map((id) => byId.get(id)).filter((t): t is PartnerTaskTemplate => !!t)
  return {
    steps: of(picked ?? defaultIds).filter((t) => !isJytCheck(t)),
    jytCheck: of(defaultIds).find(isJytCheck) ?? null,
  }
}

/** What can still be added: production steps of JYT's, and the partner's own. Each once. */
export const addableSteps = (templates: PartnerTaskTemplate[], steps: PartnerTaskTemplate[]): PartnerTaskTemplate[] => {
  const used = new Set(steps.map((s) => s.id))
  return templates.filter(
    (t) => !used.has(t.id) && !isJytCheck(t) && (t.owner === "partner" || t.category?.name === "Production")
  )
}

/** Sent with the job only when the producer changed something; otherwise the server's defaults apply. */
export const stepsPayload = (picked: string[] | null): { task_template_ids?: string[] } =>
  picked?.length ? { task_template_ids: picked } : {}
