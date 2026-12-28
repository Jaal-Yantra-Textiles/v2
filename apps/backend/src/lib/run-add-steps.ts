/**
 * Admin: give steps to a run that is already out with its maker and has none
 * (founder 2026-12-28 — Sharlho's run and the other runs made before partner
 * runs got their steps).
 *
 * Uses the same task creator as dispatch (attach-production-run-tasks), never
 * changes the run's status and never re-sends the job notice. A run that has
 * steps is refused; asking again for exactly the steps it already has answers
 * "already" and writes nothing.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../modules/design_inquiry"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { attachProductionRunTasksWorkflow, runHasSteps } from "../workflows/production-runs/attach-production-run-tasks"
import { isEstimateRun } from "../workflows/production-runs/lib/estimate-stage"
import { defaultTemplatesFor, resolvePartnerTemplateSelection } from "./partner-task-templates"
import { runStepKindForTechnique, type RunStepKind } from "./production-run-steps"

/** The kind of work a run is, from its estimate request's technique. Stitching when unknown. */
export async function runStepKindForRun(container: any, run: any): Promise<RunStepKind> {
  const inquiryId = run?.metadata?.design_inquiry_id
  if (!inquiryId) return "stitching"
  try {
    const svc: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const inquiry: any = await svc.retrieveDesignInquiry(inquiryId)
    return runStepKindForTechnique(inquiry?.facets?.technique)
  } catch {
    return "stitching"
  }
}

/**
 * A run may be given steps here when it is with its maker (sent / accepted /
 * in progress). An estimate later stage waiting at `approved` too. Any other
 * `approved` run is waiting for admin dispatch, which makes its steps itself —
 * adding them here first would double them.
 */
export function whyRunCannotTakeSteps(run: any): string | null {
  if (!run) return "Production run not found"
  if (!run.partner_id) return "This run has no maker yet"
  const s = String(run.status)
  if (s === "sent_to_partner" || s === "in_progress") return null
  if (s === "approved" && isEstimateRun(run)) return null
  if (s === "approved") return "This run waits for dispatch; send it to production with templates instead"
  return `A ${s} run cannot be given steps`
}

export type AddStepsResult = {
  production_run_id: string
  already: boolean
  template_ids: string[]
  task_ids: string[]
  source: "pick" | "default" | null
}

export async function addStepsToRun(
  container: any,
  runId: string,
  templateIds?: string[] | null
): Promise<AddStepsResult> {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Production run not found")
  const why = whyRunCannotTakeSteps(run)
  if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)

  // Scoped like a partner's pick: JYT's templates or the run partner's own.
  const picked = templateIds?.length
    ? (await resolvePartnerTemplateSelection(container, run.partner_id, templateIds)).map((t) => String(t.id))
    : null

  if (await runHasSteps(container, run)) {
    const have: string[] = run.dispatched_template_ids ?? []
    const asked = picked ?? (await defaultTemplatesFor(container, await runStepKindForRun(container, run))).map((t) => String(t.id))
    if (asked.length && have.length === asked.length && have.every((id, i) => id === asked[i])) {
      return { production_run_id: run.id, already: true, template_ids: have, task_ids: [], source: null }
    }
    throw new MedusaError(MedusaError.Types.CONFLICT, "This run already has its steps; nothing was added")
  }

  const { result } = await attachProductionRunTasksWorkflow(container).run({
    input: {
      production_run_id: run.id,
      template_ids: picked,
      picked_by_partner_id: run.partner_id,
      kind: await runStepKindForRun(container, run),
    },
  })
  if (result.skipped) {
    // Another call gave it steps between the check and the lock, or no default exists here.
    if (result.skipped === "already has steps") {
      throw new MedusaError(MedusaError.Types.CONFLICT, "This run already has its steps; nothing was added")
    }
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `No steps added: ${result.skipped}`)
  }
  return {
    production_run_id: run.id,
    already: false,
    template_ids: result.template_ids,
    task_ids: result.task_ids,
    source: result.source as any,
  }
}
