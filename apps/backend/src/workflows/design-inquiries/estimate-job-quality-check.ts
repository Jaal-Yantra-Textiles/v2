import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { alertAdmin } from "../../lib/payments/purchase-bill-payu"
import { askMakerAboutFault, isSampleJob } from "../../lib/sample-fault-ask"
import { readSampleReceipt } from "../../lib/producer-parcels"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { isInspected } from "../../modules/inventory_orders/lib/inspection-fee"
import { fabricNames, fabricPiecesCredit, failedFabricsProblem } from "../../modules/inventory_orders/lib/fabric-pieces"
import { jobPattern } from "../../modules/inventory_orders/lib/sample-price"
import { billRefundDue, nextBillStatus } from "../../modules/inventory_orders/lib/purchase-bill"
import {
  MAX_REWORK_TRIES,
  jobNetAmount,
  makerOwedOnJob,
  nextFailureOutcome,
  reworkCount,
} from "../../modules/inventory_orders/lib/purchase-bill-job"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../modules/payment_submissions"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { TASKS_MODULE } from "../../modules/tasks"
import { cancelOpenBillPayment } from "../inventory_orders/purchase-bill"
import { refreshUnclaimedDraftPayouts } from "../payment_submissions/lib/refresh-draft-payouts"
import { setTaskProductionRun } from "../production-runs/lib/run-partner-tasks"
import { createTaskWorkflow } from "../tasks/create-task"
import { createTaskAssignmentWorkflow } from "../tasks/create-task-assignment"
import { sendPartnerText } from "../whatsapp/send-partner-text"
import { ESTIMATE_RUN_SOURCE } from "./estimate-job-constants"
import { formatMoney } from "../inventory_orders/lib/order-whatsapp-text"

/**
 * #2753 QC — the producer checks a maker's finished work before paying the balance.
 *
 * Founder, 2026-12-05:
 *  · When the maker's run completes, a "Maker job quality check" task (a task
 *    TEMPLATE, so the wording can be edited in the admin) goes to the
 *    PRODUCER, done for their own run.
 *  · Finishing it = PASSED: `quality_checked_at` on the job; the balance can be
 *    paid (`openPurchaseBillPaymentStep`) and, once the bill is paid in full,
 *    the maker's payout can be approved (`review-payment-submission`).
 *  · FAILED = the supplier rule: the maker reworks the same pieces (a "Maker
 *    job rework" task), then the producer checks again — two reworks; the
 *    third failure returns the job's money to the producer (a credit on the
 *    bill) and the maker is not paid. JYT may instead give a PARTIAL CREDIT:
 *    the work is kept and the credit comes off the bill and the maker's payout.
 *  · A failed SAMPLE (founder, 2026-12-31) asks the maker first whether it is
 *    their mistake: lib/sample-fault-ask and ./sample-fault.
 *
 *  · With JYT's paid inspection the pieces go to JYT first: the producer's
 *    check opens when JYT's report is in (record-jyt-inspection.ts).
 *
 * A rework is the SAME pieces reworked, not a second run: completing a run
 * stocks its output and rolls it into the producer's run, so a second run
 * would count the pieces twice.
 *
 * Every decision is a `inventory_purchase_bill_job_check` row. Each step that
 * moves state does it with ONE conditional UPDATE, so a repeated event or a
 * double click cannot decide twice.
 *
 * 🔴 The tasks are linked through `production_run_partner_task`, never the
 * `production-runs-tasks` link and never `metadata.production_run_id`: those
 * make a task one of the run's OWN steps (force-completed with the run, read
 * by the run-status subscriber).
 */

export const QUALITY_CHECK_TEMPLATE_NAME = "Maker job quality check"
export const QUALITY_CHECK_TASK_PURPOSE = "estimate_job_quality_check"
export const REWORK_TEMPLATE_NAME = "Maker job rework"
export const REWORK_TASK_PURPOSE = "estimate_job_rework"

/** Nobody is asked about a failed sample any more. */
const NO_FAULT_QUESTION = "fault_check_id = null, fault_told_at = null, fault_with_jyt_at = null"

/** Placeholder written while a task is being made, so a second event stops at the claim. */
const CLAIMING = "claiming"

const QUALITY_CHECK_DESCRIPTION =
  "The maker has finished your job. Check the pieces they made (count, size, finish, " +
  "colour) against your design. Mark this task done when you are happy with the work — " +
  "the balance then becomes payable and the maker is paid once it is in. If something " +
  "is wrong, report it on the job instead: the maker reworks it (up to two times) and you check again."

const REWORK_DESCRIPTION =
  "The producer checked the pieces you made and something is not right — their notes are on this task. " +
  "Rework the same pieces and mark this task done when they are ready; the producer then checks again."

const TEMPLATES: Record<string, { description: string; purpose: string }> = {
  [QUALITY_CHECK_TEMPLATE_NAME]: { description: QUALITY_CHECK_DESCRIPTION, purpose: QUALITY_CHECK_TASK_PURPOSE },
  [REWORK_TEMPLATE_NAME]: { description: REWORK_DESCRIPTION, purpose: REWORK_TASK_PURPOSE },
}

/**
 * The template, made on first use so a fresh database works. No cost: checking
 * or reworking your own job is not separately paid work. An admin may edit the
 * wording; the name is what we look it up by.
 */
export async function ensureJobTaskTemplate(container: any, name: string): Promise<void> {
  const tasks: any = container.resolve(TASKS_MODULE)
  const [existing] = await tasks.listTaskTemplates({ name }, { take: 1 })
  if (existing) return
  const t = TEMPLATES[name]
  await tasks.createTaskTemplates({
    name,
    description: t.description,
    priority: "high",
    estimated_cost: null,
    eventable: false,
    notifiable: false,
    metadata: { system: true, purpose: t.purpose, issue: "#2753" },
  })
}

/** Kept for callers of the first version. */
export const ensureQualityCheckTemplate = (container: any) => ensureJobTaskTemplate(container, QUALITY_CHECK_TEMPLATE_NAME)

const firstTaskId = (result: any): string | null => {
  const t = result?.withTemplates ?? result?.withoutTemplates ?? result?.withParent
  if (!t) return null
  if (Array.isArray(t)) return t[0]?.id ?? null
  if (t.parent?.id) return t.parent.id
  return t.id ?? null
}

const designNameOf = async (container: any, designId: string) => {
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: designId } })
    return (data?.[0]?.name as string) || "your design"
  } catch {
    return "your design"
  }
}

/**
 * A task from a job template, assigned to a partner, done for a run.
 *
 * 🔴 A templated task keeps only the TEMPLATE's metadata: createTaskWorkflow
 * hands the service `{ originalInput, template_ids }` and the service never
 * unwraps `originalInput`, so a caller's metadata / dates / status are dropped
 * (found by #2769's test). The job's ids are what let finishing the task move
 * the job, so they are written explicitly after creation.
 */
async function makeJobTask(
  container: any,
  input: {
    template: string
    partner_id: string
    run_id: string | null
    description?: string
    metadata: Record<string, unknown>
  }
): Promise<string> {
  await ensureJobTaskTemplate(container, input.template)
  const { result } = await createTaskWorkflow(container).run({
    input: { title: input.template, template_names: [input.template] } as any,
  })
  const taskId = firstTaskId(result)
  if (!taskId) throw new Error("the task workflow returned no task")
  try {
    const tasks: any = container.resolve(TASKS_MODULE)
    const made: any = await tasks.retrieveTask(taskId)
    await tasks.updateTasks({
      id: taskId,
      status: "pending",
      end_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      ...(input.description ? { description: input.description } : {}),
      metadata: { ...(made?.metadata ?? {}), ...input.metadata, purpose: TEMPLATES[input.template].purpose },
    })
    // `notify` sends this task's own message; don't tell the partner twice.
    await createTaskAssignmentWorkflow(container).run({ input: { taskId, partnerId: input.partner_id, notify: false } })
    if (input.run_id) {
      await setTaskProductionRun(container, { task_id: taskId, partner_id: input.partner_id, production_run_id: input.run_id })
    }
  } catch (e) {
    await (container.resolve(TASKS_MODULE) as any).deleteTasks(taskId).catch(() => null)
    throw e
  }
  return taskId
}

/** The producer's check is over without them finishing it. */
export const closeCheckTask = (container: any, taskId: string | null | undefined) => closeTask(container, taskId, "cancelled")

const closeTask = async (container: any, taskId: string | null | undefined, status: "completed" | "cancelled") => {
  if (!taskId || taskId === CLAIMING) return
  const tasks: any = container.resolve(TASKS_MODULE)
  await tasks
    .updateTasks({ id: taskId, status, ...(status === "completed" ? { completed_at: new Date() } : {}) })
    .catch(() => null)
}

type Bell = { partner_id: string; title: string; description: string; url: string; resource_type: string; resource_id: string; key: string }

const notifyBell = async (container: any, input: Bell) => {
  try {
    await createPartnerNotification(container, {
      partner_id: input.partner_id,
      title: input.title,
      description: input.description,
      url: input.url,
      resource_type: input.resource_type,
      resource_id: input.resource_id,
      trigger_type: input.key.split(":")[0],
      idempotency_key: input.key,
    } as any)
  } catch {
    /* best-effort */
  }
}

const notify = async (container: any, input: Bell & { whatsapp: string }) => {
  await notifyBell(container, input)
  try {
    await sendPartnerText(container, {
      partner_id: input.partner_id,
      context_type: input.key.split(":")[0],
      context_id: input.key,
      compose: ({ greet_name }) => `Namaste ${greet_name}, ${input.whatsapp}`,
    })
  } catch {
    /* best-effort */
  }
}

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")

export const loadJob = async (container: any, jobId: string) => {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  return bills.retrievePurchaseBillJob(jobId, { relations: ["bill", "checks"] }).catch(() => null)
}

const recordCheck = async (container: any, row: Record<string, unknown>) => {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  return bills.createPurchaseBillJobChecks(row)
}

/** The bill's status follows its payments and credits (never set by hand). */
const refreshBillStatus = async (container: any, billId: string) => {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bill = await bills.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
  const next = nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? [])
  if (next !== bill.status) await bills.updatePurchaseBills({ id: billId, status: next })
}

// ─── Opening a check ────────────────────────────────────────────────────────

export type OpenQualityCheckOutcome =
  | { opened: true; task_id: string; job_id: string }
  | { opened: false; reason: "not_an_estimate_run" | "no_job" | "already_open" | "job_not_sent" | "not_current_run" | "waits_for_inspection" }

/** Which check this is: 1, and one more for each rework asked. */
export const checkRound = (job: any): number => reworkCount(job.checks) + 1

/** The maker's pieces are JYT's to inspect: staff see it, and the producer's check waits. Once per round. */
async function waitForInspection(container: any, job: any, round: number): Promise<OpenQualityCheckOutcome> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const won = await pg.raw(
    `update inventory_purchase_bill_job set inspection_waiting_since = now(), updated_at = now()
      where id = ? and inspection_waiting_since is null and quality_check_task_id is null and quality_checked_at is null
        and rework_task_id is null and status = 'sent' and deleted_at is null and (inspected_at is null or ?)
      returning id`,
    [job.id, round > 1]
  )
  if (!(won?.rows ?? []).length) return { opened: false, reason: "already_open" }
  const designName = await designNameOf(container, job.design_id)
  await alertAdmin(
    container,
    "Pieces to inspect",
    `${designName}: the maker has ${round > 1 ? "reworked" : "finished"} the pieces and sends them to JYT. When they are here, inspect them and send the report from production run ${job.production_run_id}.`
  )
  await notifyBell(container, {
    partner_id: job.bill?.buyer_partner_id,
    title: "The maker has finished. JYT inspects next",
    description: `${designName}: the pieces go to JYT. You get our report with photos, and decide from it.`,
    url: `/designs/${job.design_id}`,
    resource_type: "design",
    resource_id: job.design_id,
    key: `jyt_inspection_waiting:${job.id}:${round}`,
  })
  return { opened: false, reason: "waits_for_inspection" }
}

/** Give the producer a quality-check task for this job (first check, or after a rework). */
export async function openQualityCheckForJob(
  container: any,
  job: any,
  run: any,
  round: number,
  /** JYT's report on these pieces, when they paid for one. Without it such a job waits. */
  report?: { result: "passed" | "failed" } | null
): Promise<OpenQualityCheckOutcome> {
  if (job.status !== "sent") return { opened: false, reason: "job_not_sent" }
  if (isInspected(job) && !report) return waitForInspection(container, job, round)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // 🔴 One conditional UPDATE: a repeated event cannot make two tasks.
  const claimed = await pg.raw(
    `update inventory_purchase_bill_job set quality_check_task_id = ?, updated_at = now()
      where id = ? and quality_check_task_id is null and quality_checked_at is null
        and rework_task_id is null and status = 'sent' and deleted_at is null
      returning id`,
    [CLAIMING, job.id]
  )
  if (!(claimed?.rows ?? []).length) return { opened: false, reason: "already_open" }

  const producerId: string = job.bill?.buyer_partner_id
  const designName = await designNameOf(container, job.design_id)
  let taskId: string
  try {
    taskId = await makeJobTask(container, {
      template: QUALITY_CHECK_TEMPLATE_NAME,
      partner_id: producerId,
      run_id: run.parent_run_id ?? null,
      metadata: {
        purchase_bill_job_id: job.id,
        purchase_bill_id: job.bill?.id ?? job.bill_id ?? null,
        maker_run_id: run.id,
        producer_run_id: run.parent_run_id ?? null,
        design_id: job.design_id,
        design_name: designName,
        round,
      },
    })
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    await bills.updatePurchaseBillJobs({ id: job.id, quality_check_task_id: taskId })
  } catch (e) {
    // Release the claim so a later attempt (or an admin) can open it again.
    await pg
      .raw(`update inventory_purchase_bill_job set quality_check_task_id = null where id = ? and quality_check_task_id = ?`, [job.id, CLAIMING])
      .catch(() => null)
    throw e
  }

  if (report) {
    const found = report.result === "passed" ? "The pieces passed" : "We found something wrong"
    await notify(container, {
      partner_id: producerId,
      title: "JYT's inspection report is in",
      description: `${designName}: ${found[0].toLowerCase()}${found.slice(1)}. Read the report, then accept the work or report a problem.`,
      url: `/designs/${job.design_id}`,
      resource_type: "design",
      resource_id: job.design_id,
      key: `jyt_inspection_report:${job.id}:${round}`,
      whatsapp: `JYT has inspected "${designName}". ${found}. Read the report with photos, then accept the work or report a problem: ${portal()}/designs/${job.design_id}`,
    })
    return { opened: true, task_id: taskId, job_id: job.id }
  }
  const waits = !!(await whyNotCheckable(container, { ...job, production_run_id: run.id }, true))
  await notify(container, {
    partner_id: producerId,
    title: waits ? "The maker has finished your sample" : round > 1 ? "The maker has reworked your job — check it again" : "The maker has finished — check the work",
    description: waits
      ? `${designName}: count the pieces in when they reach you, then check them.`
      : `${designName}: check the pieces, then mark the quality check done to pay the balance.`,
    url: `/tasks/${taskId}`,
    resource_type: "task",
    resource_id: taskId,
    key: `estimate_job_quality_check:${job.id}:${round}`,
    whatsapp:
      `the maker has ${round > 1 ? "reworked" : "finished"} "${designName}". ` +
      `Please check the work and mark the quality check done; the balance is due after that: ${portal()}/tasks/${taskId}`,
  })
  return { opened: true, task_id: taskId, job_id: job.id }
}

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
  const job = await loadJob(container, jobId)
  if (!job) return { opened: false, reason: "no_job" }
  // A maker whose job moved to another maker (swap): their pieces are counted
  // in, and the check belongs to the job's current run.
  if (job.production_run_id && job.production_run_id !== run.id) return { opened: false, reason: "not_current_run" }
  return openQualityCheckForJob(container, job, run, 1)
}

// ─── Tasks finished ─────────────────────────────────────────────────────────

export type RecordQualityCheckOutcome =
  | { recorded: true; job_id: string; bill_id: string | null }
  | { recorded: false; reason: "not_a_quality_check" | "not_completed" | "already_recorded" | "not_received" }

/**
 * A sample can only be passed once it was counted in, or was lost and taken as
 * credit (there is nothing to look at, and the maker is paid what they handed
 * over). Null = go ahead. Full orders are never held here, nor is a sample JYT
 * inspected: its check only opens with our report, which is what they decide from.
 */
async function whyNotCheckable(container: any, job: any, passing: boolean): Promise<string | null> {
  if (isInspected(job)) return null
  const receipt = await readSampleReceipt(container, job?.production_run_id, job?.bill?.buyer_partner_id)
  return passing && receipt.code === "lost_credited" ? null : receipt.why
}

/** Before a partner's task is finished: refuse, instead of finishing a check that cannot count. */
export async function assertCheckTaskFinishable(container: any, taskId: string): Promise<void> {
  const task: any = await (container.resolve(TASKS_MODULE) as any).retrieveTask(taskId).catch(() => null)
  if (task?.metadata?.purpose !== QUALITY_CHECK_TASK_PURPOSE || !task.metadata.purchase_bill_job_id) return
  const job = await loadJob(container, task.metadata.purchase_bill_job_id)
  if (!job || job.quality_checked_at || job.quality_check_task_id !== taskId) return
  const why = await whyNotCheckable(container, job, true)
  if (why) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, why)
}

/**
 * The producer finished their quality-check task: PASSED. The job is checked
 * and the balance is payable. Anything else is ignored.
 */
export async function recordEstimateJobQualityChecked(container: any, taskId: string): Promise<RecordQualityCheckOutcome> {
  const tasks: any = container.resolve(TASKS_MODULE)
  const task: any = await tasks.retrieveTask(taskId).catch(() => null)
  if (!task || task.metadata?.purpose !== QUALITY_CHECK_TASK_PURPOSE) return { recorded: false, reason: "not_a_quality_check" }
  if (task.status !== "completed") return { recorded: false, reason: "not_completed" }
  const jobId: string | undefined = task.metadata?.purchase_bill_job_id
  if (!jobId) return { recorded: false, reason: "not_a_quality_check" }

  const waiting = await loadJob(container, jobId)
  if (waiting && !waiting.quality_checked_at && waiting.quality_check_task_id === taskId && (await whyNotCheckable(container, waiting, true))) {
    // Finished some other way than the portal: back to open, so it can be finished when the sample is there.
    await tasks.updateTasks({ id: taskId, status: "pending", completed_at: null })
    return { recorded: false, reason: "not_received" }
  }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // The task must be the job's CURRENT check — a closed or copied task cannot release the balance.
  // A producer who finishes it while the maker is still being asked about a
  // failed sample takes the work after all: the question closes with it.
  const updated = await pg.raw(
    `update inventory_purchase_bill_job set quality_checked_at = now(), ${NO_FAULT_QUESTION}, updated_at = now()
      where id = ? and quality_check_task_id = ? and quality_checked_at is null and deleted_at is null
      returning id, bill_id`,
    [jobId, taskId]
  )
  const row = (updated?.rows ?? [])[0]
  if (!row) return { recorded: false, reason: "already_recorded" }
  const job = await loadJob(container, jobId)
  await recordCheck(container, {
    job_id: jobId,
    result: "passed",
    task_id: taskId,
    decided_by: job?.bill?.buyer_partner_id ?? null,
    decided_by_type: "partner",
  })
  return { recorded: true, job_id: row.id, bill_id: row.bill_id ?? null }
}

/** The maker finished their rework task: the producer checks again. */
export async function recordEstimateJobReworkDone(container: any, taskId: string) {
  const tasks: any = container.resolve(TASKS_MODULE)
  const task: any = await tasks.retrieveTask(taskId).catch(() => null)
  if (!task || task.metadata?.purpose !== REWORK_TASK_PURPOSE || task.status !== "completed") {
    return { reopened: false as const }
  }
  const jobId: string | undefined = task.metadata?.purchase_bill_job_id
  if (!jobId) return { reopened: false as const }
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const cleared = await pg.raw(
    `update inventory_purchase_bill_job set rework_task_id = null, updated_at = now()
      where id = ? and rework_task_id = ? and deleted_at is null returning id`,
    [jobId, taskId]
  )
  if (!(cleared?.rows ?? []).length) return { reopened: false as const }
  const job = await loadJob(container, jobId)
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run = await runs.retrieveProductionRun(job.production_run_id)
  return { reopened: true as const, ...(await openQualityCheckForJob(container, job, run, checkRound(job))) }
}

/** One entry for "a task was completed": a producer's check, or a maker's rework. */
export async function onEstimateJobTaskCompleted(container: any, taskId: string) {
  const checked = await recordEstimateJobQualityChecked(container, taskId)
  if (checked.recorded || checked.reason !== "not_a_quality_check") return { checked }
  const reworked = await recordEstimateJobReworkDone(container, taskId)
  return { checked, reworked }
}

// ─── Deciding a check (producer's "report a problem", or JYT) ───────────────

export type DecideJobCheckInput = {
  job_id: string
  result: "passed" | "failed"
  /** JYT only: keep the work, take `credit_amount` off the bill and the maker's payout. */
  outcome?: "partial_credit"
  credit_amount?: number
  notes?: string | null
  photos?: string[] | null
  decided_by: string | null
  decided_by_type: "partner" | "admin"
  /** For a producer: the job must be on THEIR bill. */
  buyer_partner_id?: string
  /** The maker agreed it is their mistake, or JYT tells them itself: no second message for the rework. */
  maker_knows?: boolean
  /** A sample made in each fabric: which are not right, and whether those are made again (default) or credited. */
  failed_fabric_ids?: string[] | null
  failed_remedy?: "redo" | "credit" | null
}

export type DecideJobCheckResult = {
  job_id: string
  check_id: string
  outcome: "passed" | "rework" | "money_back" | "partial_credit" | "asked_maker"
  rework_task_id?: string
  credit_amount?: number
  /** money_back: what the producer paid that is now due back (never more than they paid). */
  refund_due?: number
  reworks_used: number
}

const NOT_OPEN =
  "There is no open quality check on this job: the maker has not finished it yet, a rework is in progress, or it was already decided."

/**
 * Decide the job's open quality check. The rework / money-back choice is the
 * RULE's, not the caller's: a failed check is a rework until two have been
 * used, then the money comes back. A partial credit is JYT's alone.
 */
export async function decideEstimateJobCheck(container: any, input: DecideJobCheckInput): Promise<DecideJobCheckResult> {
  const job: any = await loadJob(container, input.job_id)
  if (!job || (input.buyer_partner_id && job.bill?.buyer_partner_id !== input.buyer_partner_id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Job not found")
  }
  const openTask: string | null = job.quality_check_task_id && job.quality_check_task_id !== CLAIMING ? job.quality_check_task_id : null
  if (job.status !== "sent" || job.quality_checked_at || job.rework_task_id || !openTask) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
  }
  if (job.fault_check_id && !(input.result === "passed" && input.decided_by_type === "partner")) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      input.decided_by_type === "admin"
        ? "This sample waits for the maker's answer, or for JYT to say whose mistake it is: use the fault decision."
        : "You already reported this sample. The maker is asked about it, and you hear from us."
    )
  }
  if (input.outcome === "partial_credit" && input.decided_by_type !== "admin") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only JYT can give a partial credit")
  }
  if (input.result === "failed" && input.outcome !== "partial_credit" && !String(input.notes ?? "").trim()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say what is wrong — the maker reads it to rework the pieces")
  }
  const wrongFabrics =
    input.result === "passed"
      ? input.failed_fabric_ids?.length ? "A check that passed has no failed fabric" : null
      : input.outcome === "partial_credit" && !input.failed_fabric_ids?.length
        ? null
        : failedFabricsProblem(job, input.failed_fabric_ids, input.failed_remedy)
  if (wrongFabrics) throw new MedusaError(MedusaError.Types.INVALID_DATA, wrongFabrics)
  const unseen = await whyNotCheckable(container, job, input.result === "passed")
  if (unseen && input.decided_by_type !== "admin") throw new MedusaError(MedusaError.Types.NOT_ALLOWED, unseen)
  if (unseen && !String(input.notes ?? "").trim()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `${unseen}. JYT can still decide: say why in the notes`)
  }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const checks: any[] = (job.checks ?? []).filter(Boolean)
  const base = {
    job_id: job.id,
    task_id: openTask,
    notes: input.notes ?? null,
    photos: input.photos?.length ? input.photos : null,
    decided_by: input.decided_by,
    decided_by_type: input.decided_by_type,
    ...failedPart(input),
  }

  // ── Passed (JYT on the producer's behalf; the producer passes by finishing the task).
  if (input.result === "passed") {
    const won = await pg.raw(
      `update inventory_purchase_bill_job set quality_checked_at = now(), ${NO_FAULT_QUESTION}, updated_at = now()
        where id = ? and quality_check_task_id = ? and quality_checked_at is null and deleted_at is null returning id`,
      [job.id, openTask]
    )
    if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
    const check = await recordCheck(container, { ...base, result: "passed" })
    await closeTask(container, openTask, "completed")
    return { job_id: job.id, check_id: check.id, outcome: "passed", reworks_used: checks.filter((c) => c.outcome === "rework").length }
  }

  // ── Partial credit (JYT): the work is kept; the credit comes off the bill and the maker.
  if (input.outcome === "partial_credit") {
    // A credit is capped at what the producer is paying for the work.
    // The pattern is made and used, so it is not part of what can come back.
    const owed = Math.max(0, Math.round((jobNetAmount(job.amount, checks) - jobPattern(job)) * 100) / 100)
    const credit = Math.round(Number(input.credit_amount) * 100) / 100
    if (!(credit > 0) || credit > owed) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `A partial credit must be more than 0 and at most ${owed}`)
    }
    const check = await closeWithCredit(container, job, openTask, checks, { ...base, credit_amount: credit }, input.decided_by)
    return { job_id: job.id, check_id: check.id, outcome: "partial_credit", credit_amount: credit, reworks_used: checks.filter((c) => c.outcome === "rework").length }
  }

  // ── A failed SAMPLE: the maker is asked first whether it is their mistake.
  if (input.decided_by_type === "partner" && (await isSampleJob(container, job))) {
    const asked = await askMakerAboutFault(container, job, openTask, {
      notes: String(input.notes).trim(),
      photos: base.photos,
      decided_by: input.decided_by,
      decided_by_type: input.decided_by_type,
      ...failedPart(input),
    })
    if (!asked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
    return { job_id: job.id, check_id: asked.id, outcome: "asked_maker", reworks_used: checks.filter((c) => c.outcome === "rework").length }
  }
  return applyMakerFault(container, job, input)
}

/**
 * The maker's work failed and it is theirs to put right: a rework, or after two
 * reworks the money comes back. No new bill and no second payment either way.
 */
export async function applyMakerFault(container: any, job: any, input: DecideJobCheckInput): Promise<DecideJobCheckResult> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const openTask: string | null = job?.quality_check_task_id && job.quality_check_task_id !== CLAIMING ? job.quality_check_task_id : null
  if (!openTask || job.status !== "sent" || job.quality_checked_at) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
  const checks: any[] = (job.checks ?? []).filter(Boolean)
  const base = {
    job_id: job.id,
    task_id: openTask,
    notes: input.notes ?? null,
    photos: input.photos?.length ? input.photos : null,
    decided_by: input.decided_by,
    decided_by_type: input.decided_by_type,
    ...failedPart(input),
  }
  const outcome = nextFailureOutcome(checks)
  const failed = input.failed_fabric_ids ?? []
  // Some of the fabrics are fine: only the failed pieces' price comes back, and the job is done.
  if (failed.length && failed.length < (job.fabric_pieces ?? []).length && (outcome === "money_back" || input.failed_remedy === "credit")) {
    return creditFailedPieces(container, job, openTask, checks, input, failed)
  }
  if (outcome === "money_back") {
    return moneyBack(container, job, openTask, checks, input)
  }
  const won = await pg.raw(
    `update inventory_purchase_bill_job set quality_check_task_id = null, updated_at = now()
      where id = ? and quality_check_task_id = ? and fault_check_id is null and quality_checked_at is null and deleted_at is null returning id`,
    [job.id, openTask]
  )
  if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
  const check = await recordCheck(container, { ...base, result: "failed", outcome })
  await closeTask(container, openTask, "cancelled")
  const reworksUsed = checks.filter((c) => c.outcome === "rework").length + (outcome === "rework" ? 1 : 0)
  const designName = await designNameOf(container, job.design_id)

  {
    const reworkTaskId = await makeJobTask(container, {
      template: REWORK_TEMPLATE_NAME,
      partner_id: job.maker_partner_id,
      run_id: job.production_run_id,
      description: `${REWORK_DESCRIPTION}\n\n${failed.length ? `Only the pieces in: ${fabricNames(job, failed)}. The others are fine.\n\n` : ""}What the producer found: ${input.notes}`,
      metadata: {
        purchase_bill_job_id: job.id,
        maker_run_id: job.production_run_id,
        design_id: job.design_id,
        design_name: designName,
        check_id: check.id,
        rework: reworksUsed,
        notes: input.notes ?? null,
        photos: input.photos ?? null,
      },
    })
    await bills.updatePurchaseBillJobs({ id: job.id, rework_task_id: reworkTaskId })
    if (!input.maker_knows) await notify(container, {
      partner_id: job.maker_partner_id,
      title: "Rework needed",
      description: `${designName}: the producer found a problem — ${input.notes}`,
      url: `/tasks/${reworkTaskId}`,
      resource_type: "task",
      resource_id: reworkTaskId,
      key: `estimate_job_rework:${job.id}:${reworksUsed}`,
      whatsapp:
        `the producer checked "${designName}" and asked for a rework (${reworksUsed} of ${MAX_REWORK_TRIES}): ${input.notes}. ` +
        `Mark the task done when the pieces are ready: ${portal()}/tasks/${reworkTaskId}`,
    })
    return { job_id: job.id, check_id: check.id, outcome: "rework", rework_task_id: reworkTaskId, reworks_used: reworksUsed }
  }

}

const failedPart = (input: DecideJobCheckInput) =>
  input.failed_fabric_ids?.length ? { failed_fabrics: Array.from(new Set(input.failed_fabric_ids)), failed_remedy: input.failed_remedy ?? "redo" } : {}

/** A credit on a job whose other work is kept: the check closes, the bill and the maker's payout follow. */
async function closeWithCredit(
  container: any,
  job: any,
  openTask: string,
  checks: any[],
  row: Record<string, unknown> & { credit_amount: number; credit_jyt_amount?: number },
  decidedBy: string | null
) {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const won = await pg.raw(
    `update inventory_purchase_bill_job set quality_checked_at = now(), updated_at = now()
      where id = ? and quality_check_task_id = ? and fault_check_id is null and quality_checked_at is null and deleted_at is null returning id`,
    [job.id, openTask]
  )
  if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
  const check = await recordCheck(container, { ...row, result: "failed", outcome: "partial_credit" })
  await (container.resolve(ORDER_INVENTORY_MODULE) as any).createPurchaseBillAdjustments({
    bill_id: job.bill.id,
    kind: "credit",
    reason: "partial_credit",
    amount: row.credit_amount,
    purchase_bill_job_id: job.id,
    notes: (row.notes as string | null) ?? null,
    created_by: decidedBy,
  })
  await closeTask(container, openTask, "cancelled")
  await refreshBillStatus(container, job.bill.id)
  // What is owed changed: a link for the old amount must not be paid.
  await cancelOpenBillPayment(container, job.bill.id, "partial credit on a maker's job")
  await lowerMakerPayout(container, job.production_run_id, makerOwedOnJob(job, [...checks, { ...row, result: "failed", outcome: "partial_credit" }]).total)
  return check
}

/** A sample made in several fabrics: the failed pieces are not made again, and only their price comes back. */
async function creditFailedPieces(container: any, job: any, openTask: string, checks: any[], input: DecideJobCheckInput, failed: string[]): Promise<DecideJobCheckResult> {
  const { total, jyt } = fabricPiecesCredit(job, failed)
  const left = Math.max(0, Math.round((jobNetAmount(job.amount, checks) - jobPattern(job)) * 100) / 100)
  const credit = Math.min(total, left)
  const check = await closeWithCredit(
    container,
    job,
    openTask,
    checks,
    {
      job_id: job.id,
      task_id: openTask,
      notes: input.notes ?? null,
      photos: input.photos?.length ? input.photos : null,
      decided_by: input.decided_by,
      decided_by_type: input.decided_by_type,
      ...failedPart(input),
      credit_amount: credit,
      credit_jyt_amount: Math.min(jyt, credit),
    },
    input.decided_by
  )
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const after = await bills.retrievePurchaseBill(job.bill.id, { relations: ["payments", "adjustments"] })
  const refundDue = billRefundDue(after, after.payments ?? [], after.adjustments ?? [])
  const design = await designNameOf(container, job.design_id)
  const money = formatMoney(credit, job.bill.currency_code)
  const names = fabricNames(job, failed)
  if (refundDue > 0) {
    await alertAdmin(
      container,
      "Part of a sample failed: refund due",
      `Job ${job.id} on bill ${job.bill.id}: the pieces in ${names} failed. ${money} came off the bill; ${formatMoney(refundDue, job.bill.currency_code)} the producer paid is due back: send it and record it with record_purchase_bill_refund.`
    )
  }
  for (const [partner_id, url, description] of [
    [job.bill.buyer_partner_id, `/designs/${job.design_id}`, `${design}: the pieces in ${names} failed. ${money} comes off your bill. The others are fine.`],
    [job.maker_partner_id, `/production-runs/${job.production_run_id}`, `${design}: the pieces in ${names} are not paid. You are paid for the others.`],
  ] as const) {
    await createPartnerNotification(container, {
      partner_id,
      title: "Part of the sample is credited",
      description,
      url,
      resource_type: "design",
      resource_id: job.design_id,
      trigger_type: "sample_fabric_credited",
      idempotency_key: `sample_fabric_credited:${check.id}:${partner_id}`,
    } as any).catch(() => null)
  }
  return { job_id: job.id, check_id: check.id, outcome: "partial_credit", credit_amount: credit, refund_due: refundDue, reworks_used: checks.filter((c) => c.outcome === "rework").length }
}

/**
 * The third failure: every record change runs as `estimateJobMoneyBackWorkflow`
 * (all or nothing); the admin alert and the two messages follow, never undone.
 */
async function moneyBack(container: any, job: any, openTask: string, checks: any[], input: DecideJobCheckInput): Promise<DecideJobCheckResult> {
  // The pattern was made and used: it stays paid, whatever became of the sample.
  const pattern = jobPattern(job)
  const amount = Math.max(0, Math.round((jobNetAmount(job.amount, checks) - pattern) * 100) / 100)
  const { result, errors } = await runMoneyBack(container, {
      job_id: job.id,
      task_id: openTask,
      bill_id: job.bill.id,
      run_id: job.production_run_id ?? null,
      amount,
      notes: input.notes ?? null,
      photos: input.photos?.length ? input.photos : null,
      decided_by: input.decided_by,
      decided_by_type: input.decided_by_type,
  })
  if (errors.length) throw errors[0]
  const stockMoves = result.stockMoves as JobStockMoves
  const rejected = result.rejected as string[]
  const refundDue = Number(result.refundDue) || 0
  const check = result.check as { id: string }
  const reworksUsed = checks.filter((c) => c.outcome === "rework").length
  const designName = await designNameOf(container, job.design_id)
  const money = (n: number) => formatMoney(n, job.bill.currency_code)
  await alertAdmin(
    container,
    "Maker job failed its last check — refund due",
    `Job ${job.id} on bill ${job.bill.id} failed after ${MAX_REWORK_TRIES} reworks. ${money(amount)} came off the producer's bill; ` +
      (refundDue > 0
        ? `${money(refundDue)} of what they paid is due back: send it and record it with record_purchase_bill_refund. `
        : `nothing they paid is due back. `) +
      (pattern > 0 ? `The pattern (${money(pattern)}) was made and is still the maker's: pay it with a payout for run ${job.production_run_id}. ` : "") +
      `${rejected.length ? `Rejected the maker's payout(s) ${rejected.join(", ")}. ` : ""}${describeStockMoves(stockMoves)}`
  )
  await notify(container, {
    partner_id: job.bill.buyer_partner_id,
    title: refundDue > 0 ? "Your money is coming back" : "You owe nothing for this job",
    description:
      refundDue > 0
        ? `${designName}: the maker's work failed after two reworks. ${money(refundDue)} you paid comes back to you.`
        : `${designName}: the maker's work failed after two reworks. The job is off your bill.`,
    url: `/designs/${job.design_id}`,
    resource_type: "design",
    resource_id: job.design_id,
    key: `estimate_job_money_back:${job.id}`,
    whatsapp:
      refundDue > 0
        ? `the maker's work on "${designName}" failed after two reworks. ${money(refundDue)} you paid will be returned to you by JYT.`
        : `the maker's work on "${designName}" failed after two reworks. The job is off your bill; you owe nothing for it.`,
  })
  await notify(container, {
    partner_id: job.maker_partner_id,
    title: "Job closed — not paid",
    description: `${designName}: the work failed the producer's check after two reworks.`,
    url: `/production-runs/${job.production_run_id}`,
    resource_type: "production_run",
    resource_id: job.production_run_id,
    key: `estimate_job_closed_unpaid:${job.id}`,
    whatsapp:
      `the work on "${designName}" failed the producer's check after two reworks, so this job is closed without payment. ` +
      `The pieces are rejects: please keep them aside and do not sell them — the design belongs to the producer.`,
  })
  return { job_id: job.id, check_id: check.id, outcome: "money_back", credit_amount: amount, refund_due: refundDue, reworks_used: reworksUsed }
}

// ─── The maker's payout ─────────────────────────────────────────────────────

const openPayoutsForRun = async (container: any, runId: string) => {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run?.design_id) return []
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const items: any[] = await service.listPaymentSubmissionItems({ design_id: [String(run.design_id)] }, { relations: ["submission"] })
  return items.filter((i) => Array.isArray(i?.production_run_ids) && i.production_run_ids.includes(runId))
}

/** Money back: the maker's drafted / submitted payouts for the run are rejected. */
async function rejectMakerPayouts(container: any, runId: string | null, reason: string): Promise<string[]> {
  if (!runId) return []
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const rejected: string[] = []
  for (const item of await openPayoutsForRun(container, runId)) {
    const status = String(item.submission?.status ?? "")
    if (!["Draft", "Pending", "Under_Review"].includes(status)) continue
    await service.updatePaymentSubmissions({ id: item.submission.id, status: "Rejected", rejection_reason: reason })
    rejected.push(item.submission.id)
  }
  return rejected
}

/**
 * Partial credit: the maker is owed less. The run carries the new total (so a
 * Draft re-prices through `refreshUnclaimedDraftPayouts`); a payout already
 * submitted keeps its figure and approval refuses it above what is owed
 * (`review-payment-submission`), naming the amount to approve.
 */
async function lowerMakerPayout(container: any, runId: string | null, owed: number) {
  if (!runId) return
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  await runs.updateProductionRuns({ id: runId, partner_cost_estimate: owed, cost_type: "total" })
  await refreshUnclaimedDraftPayouts(container, runId).catch(() => null)
}

// ─── Failed pieces leave the stock count ────────────────────────────────────

type StockLine = { inventory_item_id: string; location_id: string; quantity: number }
export type JobStockMoves = { removed: StockLine[]; not_removed: StockLine[]; unrecorded: boolean }

/**
 * #2753 — a job that failed its last check: take exactly what the maker's run
 * banked (`production_runs.stocked_lines`, written at completion) back out of
 * the maker location's count. The physical pieces stay with the maker as
 * rejects; nobody paid for them and they must not be sold as stock.
 *
 * Never below what is reserved: if some units are already held for an order,
 * they are left and reported in `not_removed` for a person to sort out. A run
 * with no recorded lines (completed before they were recorded) removes
 * nothing and says so (`unrecorded`) — a count by hand, never a guess.
 * Recorded on the check row so a changed decision can put back exactly this.
 */
export async function writeOffJobStock(container: any, runId: string | null): Promise<JobStockMoves> {
  const out: JobStockMoves = { removed: [], not_removed: [], unrecorded: false }
  if (!runId) return { ...out, unrecorded: true }
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  const lines: StockLine[] = Array.isArray(run?.stocked_lines) ? run.stocked_lines : []
  if (!lines.length) return { ...out, unrecorded: true }

  const inventory: any = container.resolve(Modules.INVENTORY)
  for (const line of lines) {
    const want = Math.max(0, Number(line.quantity) || 0)
    if (!want) continue
    const [level] = await inventory
      .listInventoryLevels({ inventory_item_id: line.inventory_item_id, location_id: line.location_id })
      .catch(() => [])
    const free = level ? Math.max(0, Number(level.stocked_quantity || 0) - Number(level.reserved_quantity || 0)) : 0
    const take = Math.min(want, free)
    if (take > 0) {
      try {
        await inventory.adjustInventory(line.inventory_item_id, line.location_id, -take)
        out.removed.push({ ...line, quantity: take })
      } catch {
        out.not_removed.push({ ...line, quantity: want })
        continue
      }
    }
    if (take < want) out.not_removed.push({ ...line, quantity: want - take })
  }
  return out
}

const describeStockMoves = (m: JobStockMoves | null) => {
  if (!m) return ""
  if (m.unrecorded) {
    return "This run did not record what it stocked — count the pieces at the maker's location and correct the stock by hand."
  }
  const n = (ls: StockLine[]) => ls.reduce((s, l) => s + l.quantity, 0)
  const removed = n(m.removed)
  const left = n(m.not_removed)
  return (
    `${removed} piece(s) taken out of stock at the maker's location (they stay with the maker as rejects).` +
    (left ? ` ${left} piece(s) could NOT be removed (already reserved or missing) — check that stock by hand.` : "")
  )
}

// ─── Money back as a Medusa workflow (#3109 follow-up) ──────────────────────
//
// The third failed check used to be eleven writes in a row: a crash half way
// left a cancelled job with no credit, or a credit with the maker's payout
// still standing. Each record change is now its own step with a compensation
// that puts back exactly what it changed; the PayU link cancel, the admin
// alert and the messages run after every record change, and are never undone.

export type MoneyBackInput = {
  job_id: string
  task_id: string
  bill_id: string
  run_id: string | null
  amount: number
  notes: string | null
  photos: string[] | null
  decided_by: string | null
  decided_by_type: "partner" | "admin"
}

/** Step 1 — claim: the job leaves `sent` and the open check closes, under a conditional update. */
export const claimMoneyBackStep = createStep(
  "estimate-money-back-claim-job",
  async (input: MoneyBackInput, { container }) => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const won = await pg.raw(
      `update inventory_purchase_bill_job set quality_check_task_id = null, status = 'cancelled',
              pattern_kept_at = case when pattern_amount > 0 then now() end, updated_at = now()
        where id = ? and quality_check_task_id = ? and fault_check_id is null and quality_checked_at is null and deleted_at is null returning id`,
      [input.job_id, input.task_id]
    )
    if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
    return new StepResponse(true, { job_id: input.job_id, task_id: input.task_id })
  },
  async (claimed, { container }) => {
    if (!claimed) return
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(
      `update inventory_purchase_bill_job set quality_check_task_id = ?, status = 'sent', pattern_kept_at = null, updated_at = now()
        where id = ? and status = 'cancelled' and quality_check_task_id is null`,
      [claimed.task_id, claimed.job_id]
    )
  }
)

/** Step 2 — the failed pieces leave the maker's stock count. Undo: put back exactly what was taken. */
export const writeOffJobStockStep = createStep(
  "estimate-money-back-write-off-stock",
  async (input: { run_id: string | null }, { container }) => {
    const moves = await writeOffJobStock(container, input.run_id)
    return new StepResponse(moves, moves.removed)
  },
  async (removed, { container }) => {
    if (!removed?.length) return
    const inventory: any = container.resolve(Modules.INVENTORY)
    for (const line of removed) {
      await inventory.adjustInventory(line.inventory_item_id, line.location_id, line.quantity)
    }
  }
)

/** Step 3 — the check row. Undo: delete it. */
export const recordMoneyBackCheckStep = createStep(
  "estimate-money-back-record-check",
  async (input: { row: Record<string, unknown> }, { container }) => {
    const check = await recordCheck(container, input.row)
    return new StepResponse({ id: check.id as string }, check.id as string)
  },
  async (checkId, { container }) => {
    if (!checkId) return
    await (container.resolve(ORDER_INVENTORY_MODULE) as any).deletePurchaseBillJobChecks(checkId)
  }
)

/** Step 4 — the producer's check task is cancelled. Undo: its status before. */
export const closeCheckTaskStep = createStep(
  "estimate-money-back-close-task",
  async (input: { task_id: string }, { container }) => {
    const tasks: any = container.resolve(TASKS_MODULE)
    const before: any = await tasks.retrieveTask(input.task_id).catch(() => null)
    await closeTask(container, input.task_id, "cancelled")
    return new StepResponse(true, before ? { id: before.id as string, status: before.status as string } : undefined)
  },
  async (before, { container }) => {
    if (!before) return
    await (container.resolve(TASKS_MODULE) as any).updateTasks({ id: before.id, status: before.status })
  }
)

/** Step 5 — the job's amount comes off the bill. Undo: delete that credit. */
export const creditJobOnBillStep = createStep(
  "estimate-money-back-credit-bill",
  async (input: MoneyBackInput, { container }) => {
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const adj = await bills.createPurchaseBillAdjustments({
      bill_id: input.bill_id,
      kind: "credit",
      reason: "replacements_exhausted",
      amount: input.amount,
      purchase_bill_job_id: input.job_id,
      notes: `The maker's work failed the check after ${MAX_REWORK_TRIES} reworks. ${input.notes ?? ""}`.trim(),
      created_by: input.decided_by,
    })
    return new StepResponse({ id: adj.id as string }, adj.id as string)
  },
  async (adjustmentId, { container }) => {
    if (!adjustmentId) return
    await (container.resolve(ORDER_INVENTORY_MODULE) as any).deletePurchaseBillAdjustments(adjustmentId)
  }
)

/** Step 6 — the bill's status follows the credit. Undo: the status before. */
export const refreshBillStatusStep = createStep(
  "estimate-money-back-refresh-bill",
  async (input: { bill_id: string }, { container }) => {
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const before: any = await bills.retrievePurchaseBill(input.bill_id)
    await refreshBillStatus(container, input.bill_id)
    return new StepResponse(true, { id: input.bill_id, status: before.status as string })
  },
  async (before, { container }) => {
    if (!before) return
    await (container.resolve(ORDER_INVENTORY_MODULE) as any).updatePurchaseBills({ id: before.id, status: before.status })
  }
)

/** Step 7 — the maker's open payouts for the run are rejected. Undo: each back to its status and reason before. */
export const rejectMakerPayoutsStep = createStep(
  "estimate-money-back-reject-payouts",
  async (input: { run_id: string | null }, { container }) => {
    const before: { id: string; status: string; rejection_reason: string | null }[] = []
    if (input.run_id) {
      for (const item of await openPayoutsForRun(container, input.run_id)) {
        const status = String(item.submission?.status ?? "")
        if (!["Draft", "Pending", "Under_Review"].includes(status)) continue
        if (before.some((b) => b.id === item.submission.id)) continue
        before.push({ id: item.submission.id, status, rejection_reason: item.submission.rejection_reason ?? null })
      }
    }
    const rejected = await rejectMakerPayouts(
      container,
      input.run_id,
      "The work failed the producer's quality check after two reworks; the producer's money is returned."
    )
    return new StepResponse(rejected, before.filter((b) => rejected.includes(b.id)))
  },
  async (before, { container }) => {
    if (!before?.length) return
    const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
    for (const b of before) {
      await service.updatePaymentSubmissions({ id: b.id, status: b.status, rejection_reason: b.rejection_reason })
    }
  }
)

/**
 * Step 8 — after every record change: an open pay link for the old amount is
 * cancelled (best-effort, an outside system — never "un-cancelled"), and the
 * refund now due is read from the bill.
 */
const cancelLinkAndReadRefundStep = createStep(
  "estimate-money-back-cancel-link",
  async (input: { bill_id: string }, { container }) => {
    await cancelOpenBillPayment(container, input.bill_id, "a maker's job failed its last check").catch(() => null)
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const after: any = await bills.retrievePurchaseBill(input.bill_id, { relations: ["payments", "adjustments"] })
    return new StepResponse(billRefundDue(after, after.payments ?? [], after.adjustments ?? []))
  }
)

export const estimateJobMoneyBackWorkflow = createWorkflow(
  "estimate-job-money-back",
  (input: MoneyBackInput) => {
    claimMoneyBackStep(input)
    const runInput = transform({ input }, ({ input }) => ({ run_id: input.run_id }))
    const stockMoves = writeOffJobStockStep(runInput)
    const checkRow = transform({ input, stockMoves }, ({ input, stockMoves }) => ({
      row: {
        job_id: input.job_id,
        task_id: input.task_id,
        notes: input.notes,
        photos: input.photos,
        decided_by: input.decided_by,
        decided_by_type: input.decided_by_type,
        result: "failed",
        outcome: "money_back",
        stock_moves: stockMoves,
      },
    }))
    const check = recordMoneyBackCheckStep(checkRow)
    closeCheckTaskStep(transform({ input }, ({ input }) => ({ task_id: input.task_id })))
    creditJobOnBillStep(input)
    const billInput = transform({ input }, ({ input }) => ({ bill_id: input.bill_id }))
    refreshBillStatusStep(billInput)
    const rejected = rejectMakerPayoutsStep(runInput)
    const refundDue = cancelLinkAndReadRefundStep(billInput)
    return new WorkflowResponse({ check, stockMoves, rejected, refundDue })
  }
)

/**
 * Run the money-back workflow and hand back its errors (already compensated)
 * as plain Errors — explicit, rather than trusting `run()` to throw.
 */
export async function runMoneyBack(container: any, input: MoneyBackInput): Promise<{ result: any; errors: Error[] }> {
  const out: any = await estimateJobMoneyBackWorkflow(container).run({ input, throwOnError: false })
  const errors: Error[] = (out.errors ?? []).map((e: any) => {
    const err = e?.error
    if (err instanceof Error) return err
    return new MedusaError(err?.type ?? MedusaError.Types.UNEXPECTED_STATE, err?.message ?? String(err))
  })
  return { result: out.result, errors }
}
