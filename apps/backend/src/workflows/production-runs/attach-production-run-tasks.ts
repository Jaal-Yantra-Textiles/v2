import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"

import {
  defaultTemplatesFor,
  jytQualityCheckTemplate,
  resolvePartnerTemplateSelection,
} from "../../lib/partner-task-templates"
import { withJytCheck, type RunStepKind } from "../../lib/production-run-steps"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { TASKS_MODULE } from "../../modules/tasks"
import {
  createTasksForProductionRunStep,
  linkDesignToTasksStep,
  linkPartnerToTasksStep,
  linkProductionRunToTasksStep,
  recordDispatchedTemplateIdsStep,
  type ResolvedTemplate,
} from "./send-production-run-to-production"

/**
 * Give a run its steps (tasks) without dispatching it — founder 2026-12-28.
 *
 * Admin dispatch makes a run's tasks as it sends the run. Runs that are born
 * already sent or waiting — a maker's estimate job (start-estimate-job), a
 * partner's own run, the new maker's run after a swap — never passed through
 * dispatch, so they had no steps. This uses the SAME task creator
 * (`create-tasks-for-production-run`, `attach_only`) and the same links and
 * record as dispatch, so the tasks look exactly like a dispatched run's.
 *
 * Which steps, in order of precedence:
 *  1. `template_ids` — the producer's / partner's pick, scoped to
 *     `picked_by_partner_id`: JYT's templates or theirs, never another
 *     partner's.
 *  2. `copy_from_run_id` — the run this one continues (a swap: the new maker
 *     carries on the same steps).
 *  3. JYT's defaults for `kind` (lib/production-run-steps.ts).
 *
 * Safe to repeat: a run that already has its steps is left alone, under a
 * lock so two callers landing together make them once.
 */
export type AttachProductionRunTasksInput = {
  production_run_id: string
  template_ids?: string[] | null
  /** Whose templates the pick may use. Defaults to the run's partner. */
  picked_by_partner_id?: string | null
  copy_from_run_id?: string | null
  kind?: RunStepKind
  /**
   * A pick that no longer resolves (a template deleted since it was picked)
   * falls back to the defaults instead of failing — for paths where money is
   * already in and the job must still reach the maker. Off: it is refused.
   */
  fallback_to_defaults?: boolean
  /**
   * A partner's or producer's pick always ends with JYT's own check (founder
   * 2026-12-28); they cannot leave it out. Off only for admin, who chooses freely.
   */
  enforce_jyt_check?: boolean
}

type TaskPlan = {
  skip: boolean
  reason: string | null
  run: any
  templates: ResolvedTemplate[]
  source: "pick" | "copy" | "default" | null
}

const describe = (t: any): ResolvedTemplate => ({
  id: String(t.id),
  name: String(t.name),
  category_name: t.category?.name ?? null,
})

/** True when the run already carries production-run steps (a dispatch, or an earlier attach). */
export async function runHasSteps(container: any, run: any): Promise<boolean> {
  if (Array.isArray(run?.dispatched_template_ids) && run.dispatched_template_ids.length) return true
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "production_runs",
    fields: ["id", "tasks.id", "tasks.metadata", "tasks.deleted_at"],
    filters: { id: run.id },
  })
  const tasks: any[] = (data?.[0] as any)?.tasks ?? []
  return tasks.some((t) => t && !t.deleted_at && t.metadata?.workflow_type === "production_run")
}

export const planProductionRunTasksStep = createStep(
  "plan-production-run-tasks",
  async (input: AttachProductionRunTasksInput, { container }): Promise<StepResponse<TaskPlan>> => {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const run = await runs.retrieveProductionRun(input.production_run_id)
    if (!run) throw new MedusaError(MedusaError.Types.NOT_FOUND, `ProductionRun ${input.production_run_id} not found`)

    if (await runHasSteps(container, run)) {
      return new StepResponse({ skip: true, reason: "already has steps", run, templates: [], source: null })
    }

    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    const picker = input.picked_by_partner_id || run.partner_id

    if (input.template_ids?.length) {
      try {
        let rows = await resolvePartnerTemplateSelection(container, picker, input.template_ids)
        if (input.enforce_jyt_check) rows = withJytCheck(rows, await jytQualityCheckTemplate(container))
        return new StepResponse({ skip: false, reason: null, run, templates: rows.map(describe), source: "pick" })
      } catch (e: any) {
        if (!input.fallback_to_defaults) throw e
        logger?.warn?.(`[run-steps] ${run.id}: the picked steps no longer resolve (${e?.message}); using the defaults`)
      }
    } else if (input.copy_from_run_id) {
      const from = await runs.retrieveProductionRun(input.copy_from_run_id).catch(() => null)
      const ids: string[] = (from as any)?.dispatched_template_ids ?? []
      if (ids.length) {
        const svc: any = container.resolve(TASKS_MODULE)
        const rows: any[] = await svc.listTaskTemplates({ id: ids }, { take: null, relations: ["category"] })
        const byId = new Map(rows.map((r) => [String(r.id), r]))
        let ordered = ids.map((id) => byId.get(id)).filter(Boolean)
        if (ordered.length === ids.length) {
          // A copied run made before JYT's check existed still ends with it.
          if (input.enforce_jyt_check) ordered = withJytCheck(ordered, await jytQualityCheckTemplate(container))
          return new StepResponse({ skip: false, reason: null, run, templates: ordered.map(describe), source: "copy" })
        }
      }
    }

    const defaults = await defaultTemplatesFor(container, input.kind ?? "stitching")
    if (!defaults.length) {
      logger?.warn?.(`[run-steps] ${run.id}: none of JYT's default templates for ${input.kind ?? "stitching"} exist; no steps`)
      return new StepResponse({ skip: true, reason: "no default templates", run, templates: [], source: null })
    }
    return new StepResponse({ skip: false, reason: null, run, templates: defaults.map(describe), source: "default" })
  }
)

export const attachProductionRunTasksWorkflow = createWorkflow(
  "attach-production-run-tasks",
  (input: AttachProductionRunTasksInput) => {
    const key = transform({ input }, ({ input }) => `attach-run-tasks:${input.production_run_id}`)
    acquireLockStep({ key, timeout: 15, ttl: 60 })

    const plan = planProductionRunTasksStep(input)

    const made = when("attach-run-tasks-when-planned", { plan }, ({ plan }) => !plan.skip).then(() => {
      const tasksResult = createTasksForProductionRunStep({
        run: transform({ plan }, ({ plan }) => plan.run),
        templates: transform({ plan }, ({ plan }) => plan.templates),
        attach_only: true,
      })
      const taskIds = transform({ tasksResult }, ({ tasksResult }) =>
        ((tasksResult as any)?.tasks ?? []).map((t: any) => t.id).filter(Boolean)
      )
      linkProductionRunToTasksStep({ production_run_id: input.production_run_id, task_ids: taskIds })
      recordDispatchedTemplateIdsStep({
        production_run_id: input.production_run_id,
        template_ids: transform({ plan }, ({ plan }) => plan.templates.map((t) => t.id)),
      })
      linkPartnerToTasksStep({
        partner_id: transform({ plan }, ({ plan }) => String(plan.run.partner_id)),
        task_ids: taskIds,
      })
      return taskIds
    })

    // A run with no design (rare, admin-made) still gets its steps.
    when("attach-run-tasks-when-design", { plan }, ({ plan }) => !plan.skip && !!plan.run.design_id).then(() => {
      linkDesignToTasksStep({
        design_id: transform({ plan }, ({ plan }) => String(plan.run.design_id)),
        task_ids: transform({ made }, ({ made }) => (made as string[]) ?? []),
      })
    })

    releaseLockStep({ key })

    return new WorkflowResponse({
      production_run_id: input.production_run_id,
      skipped: transform({ plan }, ({ plan }) => (plan.skip ? plan.reason : null)),
      source: transform({ plan }, ({ plan }) => plan.source),
      template_ids: transform({ plan }, ({ plan }) => plan.templates.map((t) => t.id)),
      task_ids: transform({ made }, ({ made }) => made ?? []),
    })
  }
)
