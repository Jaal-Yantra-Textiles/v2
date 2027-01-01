import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import productionRunsTasksLink from "../../links/production-runs-tasks"
import { JYT_QUALITY_CHECK_NAME } from "../../lib/production-run-steps"
import { isJytTask } from "../../lib/task-done-by"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { type Measurement, isInspected } from "../../modules/inventory_orders/lib/inspection-fee"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { TASKS_MODULE } from "../../modules/tasks"
import { checkRound, loadJob, openQualityCheckForJob } from "./estimate-job-quality-check"

/**
 * JYT's report on pieces the producer paid us to inspect (founder, 2026-12-31).
 *
 * The report decides nothing about the work: it opens the producer's own check,
 * and they accept, report a problem, approve or stop with the actions they
 * already have. A workflow because the claim, the report and the opened check
 * stand or fall together: a report without the check would leave the producer
 * unable to decide, and the fee earned.
 */
export type RecordInspectionInput = {
  job_id: string
  result: "passed" | "failed"
  notes: string
  photos: string[]
  measurements: Measurement[]
  /** The JYT admin. */
  decided_by: string | null
}

export const NOT_WAITING =
  "There is nothing to inspect on this job now: the maker has not finished, the report is already in, or the job ended."

const claimInspectionStep = createStep(
  "claim-jyt-inspection",
  async (input: { job_id: string }, { container }) => {
    const job = await loadJob(container, input.job_id)
    if (!job) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Job not found")
    if (!isInspected(job)) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "The producer did not ask for an inspection of this job")
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    // One conditional UPDATE: two people pressing send make one report.
    const won = await pg.raw(
      `update inventory_purchase_bill_job set inspection_waiting_since = null, inspected_at = coalesce(inspected_at, now()), updated_at = now()
        where id = ? and inspection_waiting_since is not null and status = 'sent' and deleted_at is null returning id`,
      [job.id]
    )
    if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_WAITING)
    return new StepResponse(true, { id: job.id as string, waiting: job.inspection_waiting_since, inspected_at: job.inspected_at ?? null })
  },
  async (prev, { container }) => {
    if (!prev) return
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(`update inventory_purchase_bill_job set inspection_waiting_since = ?, inspected_at = ?, updated_at = now() where id = ?`, [
      prev.waiting,
      prev.inspected_at,
      prev.id,
    ])
  }
)

const writeReportStep = createStep(
  "write-jyt-inspection-report",
  async (input: RecordInspectionInput, { container }) => {
    const row = await (container.resolve(ORDER_INVENTORY_MODULE) as any).createPurchaseBillJobChecks({
      job_id: input.job_id,
      result: input.result,
      outcome: "inspection",
      notes: input.notes,
      photos: input.photos,
      measurements: input.measurements.length ? input.measurements : null,
      decided_by: input.decided_by,
      decided_by_type: "admin",
    })
    return new StepResponse({ report_id: row.id as string }, row.id as string)
  },
  async (id, { container }) => {
    if (id) await (container.resolve(ORDER_INVENTORY_MODULE) as any).deletePurchaseBillJobChecks(id)
  }
)

/** Last of what must stand together: it tells the producer. */
const openProducerCheckStep = createStep(
  "open-check-after-jyt-inspection",
  async (input: { job_id: string; result: "passed" | "failed"; report_id: string }, { container }) => {
    const job = await loadJob(container, input.job_id)
    const run = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(job.production_run_id)
    const opened = await openQualityCheckForJob(container, job, run, checkRound(job), { result: input.result })
    if (!opened.opened) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_WAITING)
    return new StepResponse({ task_id: opened.task_id, run_id: run.id as string })
  }
)

/** The run's "JYT Quality Check" step is this report. Never fails it: staff can still tick the step. */
const tickJytStepStep = createStep("tick-jyt-quality-check", async (input: { run_id: string }, { container }) => {
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const tasks: any = container.resolve(TASKS_MODULE)
    const { data } = await query.graph({
      entity: productionRunsTasksLink.entryPoint,
      fields: ["task_id"],
      filters: { production_runs_id: input.run_id },
    })
    const ids = ((data ?? []) as any[]).map((l) => l.task_id).filter(Boolean)
    const rows: any[] = ids.length ? await tasks.listTasks({ id: ids }, { take: null }) : []
    const open = rows.filter((t) => isJytTask(t) && t.title === JYT_QUALITY_CHECK_NAME && !["completed", "cancelled"].includes(t.status))
    for (const t of open) await tasks.updateTasks({ id: t.id, status: "completed", completed_at: new Date() })
    return new StepResponse({ ticked: open.length })
  } catch (e: any) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      ?.warn?.(`[jyt-inspection] run=${input.run_id}: the report is in, but its step was not ticked: ${e?.message ?? e}`)
    return new StepResponse({ ticked: 0 })
  }
})

export const recordJytInspectionWorkflow = createWorkflow("record-jyt-inspection", function (input: RecordInspectionInput) {
  claimInspectionStep({ job_id: input.job_id })
  const report = writeReportStep(input)
  const opened = openProducerCheckStep(
    transform({ input, report }, ({ input, report }) => ({ job_id: input.job_id, result: input.result, report_id: report.report_id }))
  )
  tickJytStepStep(transform({ opened }, ({ opened }) => ({ run_id: opened.run_id })))
  return new WorkflowResponse(transform({ report, opened }, ({ report, opened }) => ({ report_id: report.report_id, check_task_id: opened.task_id })))
})
