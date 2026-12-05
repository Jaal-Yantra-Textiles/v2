import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { TASKS_MODULE } from "../../modules/tasks"
import { setTaskProductionRun } from "../production-runs/lib/run-partner-tasks"
import { createTaskWorkflow } from "../tasks/create-task"
import { createTaskAssignmentWorkflow } from "../tasks/create-task-assignment"
import { sendPartnerText } from "../whatsapp/send-partner-text"
import { ESTIMATE_RUN_SOURCE } from "./estimate-job-constants"

/**
 * #2753 QC — the producer checks a maker's finished work before paying the balance.
 *
 * Founder, 2026-12-05: when the maker's run completes, a "Maker job quality
 * check" task (a task TEMPLATE, so the wording can be edited in the admin)
 * goes to the PRODUCER, done for their own run. Finishing it records
 * `quality_checked_at` on the job; from then the balance can be paid
 * (`openPurchaseBillPaymentStep`) and, once the bill is paid in full, the
 * maker's payout can be approved (`review-payment-submission`).
 *
 * 🔴 The task is linked through `production_run_partner_task`, never the
 * `production-runs-tasks` link and never `metadata.production_run_id`: those
 * make a task one of the run's OWN steps (force-completed with the run, read
 * by the run-status subscriber). This one is the producer's, on the side.
 *
 * Both entry points are idempotent — `production_run.completed` and the task
 * update can each arrive more than once.
 */

export const QUALITY_CHECK_TEMPLATE_NAME = "Maker job quality check"
export const QUALITY_CHECK_TASK_PURPOSE = "estimate_job_quality_check"

/** Placeholder written while the task is being made, so a second event stops at the claim. */
const CLAIMING = "claiming"

const QUALITY_CHECK_DESCRIPTION =
  "The maker has finished your job. Check the pieces they made (count, size, finish, " +
  "colour) against your design. Mark this task done when you are happy with the work — " +
  "the balance then becomes payable and the maker is paid once it is in. If something " +
  "is wrong, do not finish this task: comment on it and JYT will sort it out with the maker."

/**
 * The template, made on first use so a fresh database works. No cost: the
 * producer checking their own job is not paid work. An admin may edit the
 * wording; the name is what we look it up by.
 */
export async function ensureQualityCheckTemplate(container: any): Promise<void> {
  const tasks: any = container.resolve(TASKS_MODULE)
  const [existing] = await tasks.listTaskTemplates({ name: QUALITY_CHECK_TEMPLATE_NAME }, { take: 1 })
  if (existing) return
  await tasks.createTaskTemplates({
    name: QUALITY_CHECK_TEMPLATE_NAME,
    description: QUALITY_CHECK_DESCRIPTION,
    priority: "high",
    estimated_cost: null,
    eventable: false,
    notifiable: false,
    metadata: { system: true, purpose: QUALITY_CHECK_TASK_PURPOSE, issue: "#2753" },
  })
}

const firstTaskId = (result: any): string | null => {
  const t = result?.withTemplates ?? result?.withoutTemplates ?? result?.withParent
  if (!t) return null
  if (Array.isArray(t)) return t[0]?.id ?? null
  if (t.parent?.id) return t.parent.id
  return t.id ?? null
}

export type OpenQualityCheckOutcome =
  | { opened: true; task_id: string; job_id: string }
  | { opened: false; reason: "not_an_estimate_run" | "no_job" | "already_open" | "job_not_sent" }

/**
 * The maker's run completed: give the producer their quality-check task.
 * A run that is not a maker's estimate job is ignored.
 */
export async function openEstimateJobQualityCheck(container: any, makerRunId: string): Promise<OpenQualityCheckOutcome> {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(makerRunId).catch(() => null)
  if (!run || run.metadata?.source !== ESTIMATE_RUN_SOURCE) return { opened: false, reason: "not_an_estimate_run" }
  const jobId: string | undefined = run.metadata?.purchase_bill_job_id
  if (!jobId) return { opened: false, reason: "no_job" }

  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const job: any = await bills.retrievePurchaseBillJob(jobId, { relations: ["bill"] }).catch(() => null)
  if (!job) return { opened: false, reason: "no_job" }
  if (job.status !== "sent") return { opened: false, reason: "job_not_sent" }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // 🔴 One conditional UPDATE: a repeated completion event cannot make two tasks.
  const claimed = await pg.raw(
    `update inventory_purchase_bill_job set quality_check_task_id = ?, updated_at = now()
      where id = ? and quality_check_task_id is null and deleted_at is null
      returning id`,
    [CLAIMING, jobId]
  )
  if (!(claimed?.rows ?? []).length) return { opened: false, reason: "already_open" }

  const producerId: string = job.bill?.buyer_partner_id
  const producerRunId: string | null = run.parent_run_id ?? null
  let taskId: string | null = null
  try {
    await ensureQualityCheckTemplate(container)

    let designName = "your design"
    try {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: job.design_id } })
      designName = data?.[0]?.name || designName
    } catch {
      /* the task still goes out without the design's name */
    }

    const { result } = await createTaskWorkflow(container).run({
      input: { title: QUALITY_CHECK_TEMPLATE_NAME, template_names: [QUALITY_CHECK_TEMPLATE_NAME] } as any,
    })
    taskId = firstTaskId(result)
    if (!taskId) throw new Error("the task workflow returned no task")

    // 🔴 A templated task keeps only the TEMPLATE's metadata: createTaskWorkflow
    // hands the service `{ originalInput, template_ids }` and the service never
    // unwraps `originalInput`, so a caller's metadata / dates / status are
    // dropped (found by this PR's test). The job's ids are what let finishing
    // the task release the balance, so they are written here, explicitly.
    const tasks: any = container.resolve(TASKS_MODULE)
    const made: any = await tasks.retrieveTask(taskId)
    await tasks.updateTasks({
      id: taskId,
      status: "pending",
      end_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      metadata: {
        ...(made?.metadata ?? {}),
        purpose: QUALITY_CHECK_TASK_PURPOSE,
        purchase_bill_job_id: jobId,
        purchase_bill_id: job.bill?.id ?? job.bill_id ?? null,
        maker_run_id: run.id,
        producer_run_id: producerRunId,
        design_id: job.design_id,
        design_name: designName,
      },
    })

    await createTaskAssignmentWorkflow(container).run({ input: { taskId, partnerId: producerId } })
    if (producerRunId) {
      await setTaskProductionRun(container, {
        task_id: taskId,
        partner_id: producerId,
        production_run_id: producerRunId,
      })
    }
    await bills.updatePurchaseBillJobs({ id: jobId, quality_check_task_id: taskId })
  } catch (e) {
    // Release the claim so a later attempt (or an admin) can open it again.
    await pg
      .raw(
        `update inventory_purchase_bill_job set quality_check_task_id = null, updated_at = now()
          where id = ? and quality_check_task_id = ?`,
        [jobId, CLAIMING]
      )
      .catch(() => null)
    if (taskId) {
      await (container.resolve(TASKS_MODULE) as any).deleteTasks(taskId).catch(() => null)
    }
    throw e
  }

  await notifyProducer(container, {
    producer_id: producerId,
    task_id: taskId,
    job_id: jobId,
    design_id: job.design_id,
  })
  return { opened: true, task_id: taskId, job_id: jobId }
}

async function notifyProducer(
  container: any,
  input: { producer_id: string; task_id: string; job_id: string; design_id: string }
) {
  const base = (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
  const url = `/tasks/${input.task_id}`
  let designName = "your design"
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: input.design_id } })
    designName = data?.[0]?.name || designName
  } catch {
    /* best-effort */
  }
  try {
    await createPartnerNotification(container, {
      partner_id: input.producer_id,
      title: "The maker has finished — check the work",
      description: `${designName}: check the pieces, then mark the quality check done to pay the balance.`,
      url,
      resource_type: "task",
      resource_id: input.task_id,
      trigger_type: "estimate_job_quality_check",
      idempotency_key: `estimate_job_quality_check:${input.job_id}`,
    } as any)
  } catch {
    /* best-effort */
  }
  try {
    await sendPartnerText(container, {
      partner_id: input.producer_id,
      context_type: "estimate_job_quality_check",
      context_id: input.job_id,
      compose: ({ greet_name }) =>
        `Namaste ${greet_name}, the maker has finished "${designName}". ` +
        `Please check the work and mark the quality check done; the balance is due after that: ${base}${url}`,
    })
  } catch {
    /* best-effort */
  }
}

export type RecordQualityCheckOutcome =
  | { recorded: true; job_id: string; bill_id: string | null }
  | { recorded: false; reason: "not_a_quality_check" | "not_completed" | "already_recorded" }

/**
 * The producer finished their quality-check task: the job is checked and the
 * balance is payable. Anything else (another task, or this one not finished)
 * is ignored.
 */
export async function recordEstimateJobQualityChecked(container: any, taskId: string): Promise<RecordQualityCheckOutcome> {
  const tasks: any = container.resolve(TASKS_MODULE)
  const task: any = await tasks.retrieveTask(taskId).catch(() => null)
  if (!task || task.metadata?.purpose !== QUALITY_CHECK_TASK_PURPOSE) return { recorded: false, reason: "not_a_quality_check" }
  if (task.status !== "completed") return { recorded: false, reason: "not_completed" }
  const jobId: string | undefined = task.metadata?.purchase_bill_job_id
  if (!jobId) return { recorded: false, reason: "not_a_quality_check" }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // The task must be the job's own — a copied task cannot release someone else's balance.
  const updated = await pg.raw(
    `update inventory_purchase_bill_job set quality_checked_at = now(), updated_at = now()
      where id = ? and quality_check_task_id = ? and quality_checked_at is null and deleted_at is null
      returning id, bill_id`,
    [jobId, taskId]
  )
  const row = (updated?.rows ?? [])[0]
  if (!row) return { recorded: false, reason: "already_recorded" }
  return { recorded: true, job_id: row.id, bill_id: row.bill_id ?? null }
}
