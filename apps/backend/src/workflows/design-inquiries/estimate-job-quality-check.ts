import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { alertAdmin } from "../../lib/payments/purchase-bill-payu"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { billRefundDue, nextBillStatus } from "../../modules/inventory_orders/lib/purchase-bill"
import {
  MAX_REWORK_TRIES,
  jobNetAmount,
  makerOwedForJob,
  nextFailureOutcome,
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

const closeTask = async (container: any, taskId: string | null | undefined, status: "completed" | "cancelled") => {
  if (!taskId || taskId === CLAIMING) return
  const tasks: any = container.resolve(TASKS_MODULE)
  await tasks
    .updateTasks({ id: taskId, status, ...(status === "completed" ? { completed_at: new Date() } : {}) })
    .catch(() => null)
}

const notify = async (
  container: any,
  input: { partner_id: string; title: string; description: string; url: string; resource_type: string; resource_id: string; key: string; whatsapp: string }
) => {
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

const loadJob = async (container: any, jobId: string) => {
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
  | { opened: false; reason: "not_an_estimate_run" | "no_job" | "already_open" | "job_not_sent" }

/** Give the producer a quality-check task for this job (first check, or after a rework). */
async function openQualityCheckForJob(container: any, job: any, run: any, round: number): Promise<OpenQualityCheckOutcome> {
  if (job.status !== "sent") return { opened: false, reason: "job_not_sent" }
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

  await notify(container, {
    partner_id: producerId,
    title: round > 1 ? "The maker has reworked your job — check it again" : "The maker has finished — check the work",
    description: `${designName}: check the pieces, then mark the quality check done to pay the balance.`,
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
  return openQualityCheckForJob(container, job, run, 1)
}

// ─── Tasks finished ─────────────────────────────────────────────────────────

export type RecordQualityCheckOutcome =
  | { recorded: true; job_id: string; bill_id: string | null }
  | { recorded: false; reason: "not_a_quality_check" | "not_completed" | "already_recorded" }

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

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // The task must be the job's CURRENT check — a closed or copied task cannot release the balance.
  const updated = await pg.raw(
    `update inventory_purchase_bill_job set quality_checked_at = now(), updated_at = now()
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
  const round = (job.checks ?? []).filter((c: any) => c.result === "failed" && c.outcome === "rework").length + 1
  return { reopened: true as const, ...(await openQualityCheckForJob(container, job, run, round)) }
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
}

export type DecideJobCheckResult = {
  job_id: string
  check_id: string
  outcome: "passed" | "rework" | "money_back" | "partial_credit"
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
  if (input.outcome === "partial_credit" && input.decided_by_type !== "admin") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only JYT can give a partial credit")
  }
  if (input.result === "failed" && input.outcome !== "partial_credit" && !String(input.notes ?? "").trim()) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say what is wrong — the maker reads it to rework the pieces")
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
  }

  // ── Passed (JYT on the producer's behalf; the producer passes by finishing the task).
  if (input.result === "passed") {
    const won = await pg.raw(
      `update inventory_purchase_bill_job set quality_checked_at = now(), updated_at = now()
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
    const owed = jobNetAmount(job.amount, checks)
    const credit = Math.round(Number(input.credit_amount) * 100) / 100
    if (!(credit > 0) || credit > owed) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `A partial credit must be more than 0 and at most ${owed}`)
    }
    const won = await pg.raw(
      `update inventory_purchase_bill_job set quality_checked_at = now(), updated_at = now()
        where id = ? and quality_check_task_id = ? and quality_checked_at is null and deleted_at is null returning id`,
      [job.id, openTask]
    )
    if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
    const check = await recordCheck(container, { ...base, result: "failed", outcome: "partial_credit", credit_amount: credit })
    await bills.createPurchaseBillAdjustments({
      bill_id: job.bill.id,
      kind: "credit",
      reason: "partial_credit",
      amount: credit,
      purchase_bill_job_id: job.id,
      notes: input.notes ?? null,
      created_by: input.decided_by,
    })
    await closeTask(container, openTask, "cancelled")
    await refreshBillStatus(container, job.bill.id)
    // What is owed changed: a link for the old amount must not be paid.
    await cancelOpenBillPayment(container, job.bill.id, "partial credit on a maker's job")
    await lowerMakerPayout(container, job.production_run_id, makerOwedForJob(job.amount, [...checks, { result: "failed", outcome: "partial_credit", credit_amount: credit }], job.commission_bps))
    return { job_id: job.id, check_id: check.id, outcome: "partial_credit", credit_amount: credit, reworks_used: checks.filter((c) => c.outcome === "rework").length }
  }

  // ── Failed: rework, or — after two reworks — the money comes back.
  const outcome = nextFailureOutcome(checks)
  const won = await pg.raw(
    `update inventory_purchase_bill_job set quality_check_task_id = null, updated_at = now()
      ${outcome === "money_back" ? ", status = 'cancelled'" : ""}
      where id = ? and quality_check_task_id = ? and quality_checked_at is null and deleted_at is null returning id`,
    [job.id, openTask]
  )
  if (!(won?.rows ?? []).length) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, NOT_OPEN)
  // Money back: the failed pieces leave the stock count (they stay with the
  // maker as rejects; nobody paid for them and the design is the producer's).
  const stockMoves = outcome === "money_back" ? await writeOffJobStock(container, job.production_run_id) : null
  const check = await recordCheck(container, { ...base, result: "failed", outcome, ...(stockMoves ? { stock_moves: stockMoves } : {}) })
  await closeTask(container, openTask, "cancelled")
  const reworksUsed = checks.filter((c) => c.outcome === "rework").length + (outcome === "rework" ? 1 : 0)
  const designName = await designNameOf(container, job.design_id)

  if (outcome === "rework") {
    const reworkTaskId = await makeJobTask(container, {
      template: REWORK_TEMPLATE_NAME,
      partner_id: job.maker_partner_id,
      run_id: job.production_run_id,
      description: `${REWORK_DESCRIPTION}\n\nWhat the producer found: ${input.notes}`,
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
    await notify(container, {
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

  // Money back: the job's amount comes off the bill; the maker is not paid.
  // The producer gets back everything they paid for the work, JYT's share included.
  const amount = jobNetAmount(job.amount, checks)
  await bills.createPurchaseBillAdjustments({
    bill_id: job.bill.id,
    kind: "credit",
    reason: "replacements_exhausted",
    amount,
    purchase_bill_job_id: job.id,
    notes: `The maker's work failed the check after ${MAX_REWORK_TRIES} reworks. ${input.notes ?? ""}`.trim(),
    created_by: input.decided_by,
  })
  await refreshBillStatus(container, job.bill.id)
  await cancelOpenBillPayment(container, job.bill.id, "a maker's job failed its last check")
  // What actually comes back is what the producer PAID beyond what they now
  // owe (a deposit-only bill gets its deposit back, not the full job price).
  const after: any = await bills.retrievePurchaseBill(job.bill.id, { relations: ["payments", "adjustments"] })
  const refundDue = billRefundDue(after, after.payments ?? [], after.adjustments ?? [])
  const rejected = await rejectMakerPayouts(container, job.production_run_id, "The work failed the producer's quality check after two reworks; the producer's money is returned.")
  await alertAdmin(
    container,
    "Maker job failed its last check — refund due",
    `Job ${job.id} on bill ${job.bill.id} failed after ${MAX_REWORK_TRIES} reworks. ₹${amount} came off the producer's bill; ` +
      (refundDue > 0
        ? `₹${refundDue} of what they paid is due back: send it and record it with record_purchase_bill_refund. `
        : `nothing they paid is due back. `) +
      `${rejected.length ? `Rejected the maker's payout(s) ${rejected.join(", ")}. ` : ""}${describeStockMoves(stockMoves)}`
  )
  await notify(container, {
    partner_id: job.bill.buyer_partner_id,
    title: refundDue > 0 ? "Your money is coming back" : "You owe nothing for this job",
    description:
      refundDue > 0
        ? `${designName}: the maker's work failed after two reworks. ₹${refundDue} you paid comes back to you.`
        : `${designName}: the maker's work failed after two reworks. The job is off your bill.`,
    url: `/designs/${job.design_id}`,
    resource_type: "design",
    resource_id: job.design_id,
    key: `estimate_job_money_back:${job.id}`,
    whatsapp:
      refundDue > 0
        ? `the maker's work on "${designName}" failed after two reworks. ₹${refundDue} you paid will be returned to you by JYT.`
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
