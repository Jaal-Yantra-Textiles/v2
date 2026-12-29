import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { createPartnerNotification } from "../../../lib/notifications/create-partner-notification"
import { currencyOfRun } from "../../../lib/work-orders/own-currency"
import { formatMoney } from "../../inventory_orders/lib/order-whatsapp-text"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { TASKS_MODULE } from "../../../modules/tasks"
import { failurePieceRate } from "../../payment_submissions/lib/run-retention"
import { createTaskWorkflow } from "../../tasks/create-task"
import { createTaskAssignmentWorkflow } from "../../tasks/create-task-assignment"
import { sendPartnerText } from "../../whatsapp/send-partner-text"
import { setTaskProductionRun } from "./run-partner-tasks"

/**
 * #3095 — quality failures on a COMPLETED run, and rework (founder 2026-12-27).
 *
 * Recording is a plain write. A failure that is the maker's fault goes to
 * REWORK at once: a "Run rework" task asks the maker to remake the pieces.
 * Finishing that task marks it `reworked` — no money moves. Staff decide what
 * happens when rework fails or is refused (`settle-run-quality-failure`), or
 * send it back for a second try (at most two), or waive it.
 *
 * 🔴 State moves are ONE conditional UPDATE each, so a repeated event or a
 * double click cannot decide twice. The rework task is linked through
 * `production_run_partner_task` (never the run's own task link — that would
 * make it one of the run's steps, force-completed with the run).
 */

export const MAX_RUN_REWORK_TRIES = 2
export const RUN_REWORK_TEMPLATE_NAME = "Run rework"
export const RUN_REWORK_TASK_PURPOSE = "run_quality_rework"

const RUN_REWORK_DESCRIPTION =
  "Some pieces from your finished run did not pass the quality check — the notes and photos are on this task. " +
  "Rework (remake or repair) those pieces and mark this task done when they are ready. Reworked pieces cost you nothing."

/** Statuses a failure is still being decided in. */
export const UNSETTLED_STATUSES = ["open", "rework", "reworked"] as const

export type RecordFailureInput = {
  run_id: string
  quantity: number
  fault: "maker" | "not_maker"
  reason: string
  notes?: string | null
  photos?: unknown[] | null
  actor: { type: "partner" | "admin"; id: string | null }
  /** When a partner records it: they must be the maker on the run. */
  partner_scope?: string | null
  /**
   * The PRODUCER who hired the maker, after passing the work
   * (`lib/producer-failure-report.ts` decides who and until when). A maker's
   * own "not my fault" report does not use up what they may report.
   */
  from_producer?: { max_pieces: number }
}

/** The same report sent twice (double tap, retry) within this time is one report. */
const SAME_REPORT_MS = 10 * 60 * 1000

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")

/** Best-effort bell + WhatsApp, deduplicated by `key`. */
export const notifyMaker = async (
  container: any,
  input: { partner_id: string; run_id: string; title: string; description: string; key: string; whatsapp: string }
) => {
  try {
    await createPartnerNotification(container, {
      partner_id: input.partner_id,
      title: input.title,
      description: input.description,
      url: `${portal()}/production-runs/${input.run_id}`,
      resource_type: "production_run",
      resource_id: input.run_id,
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
      compose: ({ greet_name }: any) => `Namaste ${greet_name}, ${input.whatsapp}`,
    } as any)
  } catch {
    /* best-effort */
  }
}

/** A failure the maker reported as not their fault, not yet looked at by staff. */
export const isSelfReportedNotMaker = (f: { fault?: string | null; recorded_by_type?: string | null }) =>
  f.fault === "not_maker" && f.recorded_by_type === "partner"

/**
 * Pieces of a run already counted as failed and not cleared (reworked or waived
 * pieces are cleared). When STAFF record, a maker's own "not my fault" report
 * does not count against them: it costs nothing, and letting it fill the cap
 * would let a maker block staff from recording the real failure.
 */
export const failedPiecesOutstanding = (
  failures: Array<{ quantity?: number | null; status?: string | null; fault?: string | null; recorded_by_type?: string | null }>,
  opts?: { forStaff?: boolean }
) =>
  (failures || [])
    .filter((f) => f.status !== "waived" && f.status !== "reworked")
    .filter((f) => !(opts?.forStaff && isSelfReportedNotMaker(f)))
    .reduce((s, f) => s + (Number(f.quantity) || 0), 0)

/**
 * The most pieces a run can have failed: what was made AND paid for —
 * min(made, ordered). 🔴 Not `made` alone: ordered 10, made 12 bills 10, and a
 * cap of 12 would deduct 2 pieces the maker was never paid for.
 */
export const madeQuantity = (run: any): number => {
  const orderedRaw = Number(run?.quantity)
  const ordered = Number.isFinite(orderedRaw) && orderedRaw > 0 ? orderedRaw : null
  const madeRaw = Number(run?.produced_quantity)
  const made = run?.produced_quantity != null && Number.isFinite(madeRaw) && madeRaw >= 0 ? madeRaw : null
  if (made != null && ordered != null) return Math.min(made, ordered)
  return made ?? ordered ?? 0
}

/**
 * 🔴 Every change that can add pieces to a run's failed count (record, change
 * the fault, send back to rework, settle) runs holding this run's lock, then
 * re-reads the failures. Two staff at once — or a staff member and the maker —
 * cannot each pass the cap on their own and together go past it. The lock
 * lives on one pooled connection; `fn`'s writes use the normal connections and
 * commit on their own, so the next holder's re-read sees them.
 */
export async function withRunFailureLock<T>(container: any, runId: string, fn: () => Promise<T>): Promise<T> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  return pg.transaction(async (trx: any) => {
    await trx.raw(`select pg_advisory_xact_lock(hashtext(?))`, [`run_quality_failure:${runId}`])
    return fn()
  })
}

/**
 * Refuse a change that would count `failure` against the run while the run's
 * other counted failures already fill the cap (min(made, ordered)). Used when a
 * failure that did NOT count starts counting: a maker's own "not my fault"
 * report changed to the maker's fault, or a reworked (cleared) failure sent back
 * to rework or settled. Call it holding `withRunFailureLock`.
 */
export async function assertFailureFitsRunCap(container: any, failure: { id: string; production_run_id: string; quantity: number }) {
  const run: any = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveProductionRun(failure.production_run_id)
  const made = madeQuantity(run)
  const others = (await listRunQualityFailures(container, failure.production_run_id)).filter((f) => String(f.id) !== String(failure.id))
  const already = failedPiecesOutstanding(others, { forStaff: true })
  const quantity = Number(failure.quantity) || 0
  if (already + quantity > made) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This run was paid for ${made} piece(s) and ${already} are already counted as failed — these ${quantity} more would be too many. ` +
        `If they are the same pieces, waive one of the failures first.`
    )
  }
}

export async function listRunQualityFailures(container: any, runId: string) {
  return (await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listRunQualityFailures(
    { production_run_id: runId },
    { order: { created_at: "ASC" } }
  )) as any[]
}

/**
 * Record a failure. Refuses: a run that is not completed; another partner's
 * run (404, so its existence is not confirmed); more failed pieces than were
 * made, counting failures already open.
 */
export async function recordRunQualityFailure(container: any, input: RecordFailureInput) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(input.run_id).catch(() => null)
  if (!run || (input.partner_scope && String(run.partner_id) !== String(input.partner_scope))) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${input.run_id} not found`)
  }
  if (String(run.status) !== "completed") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `A quality failure can only be recorded on a completed run (this one is "${run.status}").`
    )
  }
  if (!run.partner_id) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This run has no maker to record a failure against.")
  }
  const quantity = Number(input.quantity)
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "quantity must be a whole number of pieces above 0")
  }
  const made = input.from_producer ? input.from_producer.max_pieces : madeQuantity(run)
  const rate = failurePieceRate(run) ?? 0
  const amount = Math.round(rate * quantity * 100) / 100
  const currency = await currencyOfRun(container, run)

  let repeated = false
  const created = await withRunFailureLock(container, run.id, async () => {
    const recorded = await listRunQualityFailures(container, run.id)
    const same = input.from_producer
      ? recorded.find(
          (f) =>
            f.metadata?.reported_by === "producer" &&
            Number(f.quantity) === quantity &&
            f.reason === input.reason &&
            (f.notes ?? null) === (input.notes ?? null) &&
            Date.now() - new Date(f.created_at).getTime() < SAME_REPORT_MS
        )
      : null
    if (same) {
      repeated = true
      return same
    }
    const already = failedPiecesOutstanding(recorded, {
      forStaff: input.actor.type === "admin" || !!input.from_producer,
    })
    if (already + quantity > made) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        input.from_producer
          ? `You passed ${made} piece(s) and ${already} are already reported as failed: ${quantity} more is too many.`
          : `This run was paid for ${made} piece(s) and ${already} are already recorded as failed — ${quantity} more is too many.`
      )
    }
    return runs.createRunQualityFailures({
    production_run_id: run.id,
    partner_id: run.partner_id,
    design_id: run.design_id ?? null,
    quantity,
    fault: input.fault,
    reason: input.reason,
    notes: input.notes ?? null,
    photos: input.photos ?? null,
    recorded_by_type: input.actor.type,
    recorded_by: input.actor.id,
    status: "open",
    rework_tries: 0,
    rate,
    amount,
    currency_code: currency,
    ...(input.from_producer ? { metadata: { reported_by: "producer" } } : {}),
    })
  })
  const failure = Array.isArray(created) ? created[0] : created
  // Already recorded and with the maker: nothing to do twice. One whose rework
  // task could not be made is still `open`, so the retry makes it.
  if (repeated && failure.status !== "open") return failure as any

  if (input.fault === "maker") {
    try {
      await startRunRework(container, failure.id)
    } catch (e: any) {
      // The same report sent twice at once: the other one is making the task.
      if (!input.from_producer || e?.type !== MedusaError.Types.CONFLICT) throw e
    }
  } else {
    if (input.actor.type === "partner") await alertStaffSelfReportedNotMaker(container, failure, run)
    await notifyMaker(container, {
      partner_id: run.partner_id,
      run_id: run.id,
      title: "Quality problem noted (not your fault)",
      description: `${quantity} piece(s) from your run were noted as failed, not your fault: ${input.reason}. Your pay is not affected.`,
      key: `run_quality_failure:${failure.id}:recorded`,
      whatsapp: `${quantity} piece(s) from your finished run were noted as failed, but not your fault (${input.reason}). Your pay is not affected.`,
    })
  }

  return (await runs.retrieveRunQualityFailure(failure.id)) as any
}

async function ensureReworkTemplate(container: any) {
  const tasks: any = container.resolve(TASKS_MODULE)
  const [existing] = await tasks.listTaskTemplates({ name: RUN_REWORK_TEMPLATE_NAME }, { take: 1 })
  if (existing) return
  await tasks.createTaskTemplates({
    name: RUN_REWORK_TEMPLATE_NAME,
    description: RUN_REWORK_DESCRIPTION,
    priority: "high",
    estimated_cost: null,
    eventable: false,
    notifiable: false,
    metadata: { system: true, purpose: RUN_REWORK_TASK_PURPOSE, issue: "#3095" },
  })
}

const firstTaskId = (result: any): string | null => {
  const t = result?.withTemplates ?? result?.withoutTemplates ?? result?.withParent
  if (!t) return null
  if (Array.isArray(t)) return t[0]?.id ?? null
  if (t.parent?.id) return t.parent.id
  return t.id ?? null
}

/**
 * Send a maker-fault failure (back) to rework: a task for the maker, linked to
 * the run. Refuses past MAX_RUN_REWORK_TRIES. One conditional UPDATE claims
 * the failure first, so a double call makes one task.
 */
export async function startRunRework(container: any, failureId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const failure: any = await runs.retrieveRunQualityFailure(failureId)
  if (failure.fault !== "maker") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a failure that is the maker's fault goes to rework.")
  }
  if (Number(failure.rework_tries) >= MAX_RUN_REWORK_TRIES) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `These pieces were already sent for rework ${failure.rework_tries} times (the most is ${MAX_RUN_REWORK_TRIES}). Settle or waive the failure instead.`
    )
  }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  // A reworked failure is cleared from the count; sending it back makes it
  // count again, so it must still fit (staff may have recorded more since).
  const claimed = await withRunFailureLock(container, String(failure.production_run_id), async () => {
    if (String(failure.status) === "reworked") await assertFailureFitsRunCap(container, failure)
    return pg.raw(
      `update run_quality_failure set status = 'rework', rework_tries = rework_tries + 1, rework_task_id = null, updated_at = now()
        where id = ? and status = ? and rework_tries = ? and deleted_at is null
        returning rework_tries`,
      [failureId, String(failure.status), Number(failure.rework_tries)]
    )
  })
  const row = (claimed?.rows ?? [])[0]
  if (!row) {
    throw new MedusaError(MedusaError.Types.CONFLICT, "This failure was changed by someone else just now — reload it.")
  }
  const tries = Number(row.rework_tries)

  let taskId: string | null = null
  try {
    await ensureReworkTemplate(container)
    const { result } = await createTaskWorkflow(container).run({
      input: { title: RUN_REWORK_TEMPLATE_NAME, template_names: [RUN_REWORK_TEMPLATE_NAME] } as any,
    })
    taskId = firstTaskId(result)
    if (!taskId) throw new Error("the task workflow returned no task")
    const tasks: any = container.resolve(TASKS_MODULE)
    const made: any = await tasks.retrieveTask(taskId)
    await tasks.updateTasks({
      id: taskId,
      status: "pending",
      end_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      description:
        `${RUN_REWORK_DESCRIPTION}\n\nPieces: ${failure.quantity}. Problem: ${failure.reason}` +
        (failure.notes ? `\nNotes: ${failure.notes}` : "") +
        (tries > 1 ? `\nThis is rework try ${tries} of ${MAX_RUN_REWORK_TRIES}.` : ""),
      metadata: {
        ...(made?.metadata ?? {}),
        purpose: RUN_REWORK_TASK_PURPOSE,
        run_quality_failure_id: failureId,
        production_run_id_ref: failure.production_run_id,
      },
    })
    await createTaskAssignmentWorkflow(container).run({
      input: { taskId, partnerId: failure.partner_id, notify: false },
    })
    await setTaskProductionRun(container, {
      task_id: taskId,
      partner_id: failure.partner_id,
      production_run_id: failure.production_run_id,
    })
  } catch (e) {
    if (taskId) await (container.resolve(TASKS_MODULE) as any).deleteTasks(taskId).catch(() => null)
    // Hand the claim back so a retry can make the task.
    await pg
      .raw(
        `update run_quality_failure set status = ?, rework_tries = rework_tries - 1, updated_at = now() where id = ? and status = 'rework' and rework_task_id is null`,
        [failure.status, failureId]
      )
      .catch(() => null)
    throw e
  }

  await pg.raw(`update run_quality_failure set rework_task_id = ?, updated_at = now() where id = ?`, [taskId, failureId])

  const payWaits =
    failure.metadata?.reported_by === "producer" ? " If this job is not paid yet, its pay waits until then." : ""
  await notifyMaker(container, {
    partner_id: failure.partner_id,
    run_id: failure.production_run_id,
    title: "Rework needed",
    description: `${failure.quantity} piece(s) from your run did not pass the quality check: ${failure.reason}. Please rework them and mark the rework task done — reworked pieces cost you nothing.${payWaits}`,
    key: `run_quality_failure:${failureId}:rework:${tries}`,
    whatsapp:
      `${failure.quantity} piece(s) from your finished run did not pass the quality check (${failure.reason}). ` +
      `Please rework them and mark the rework task done in the app — reworked pieces cost you nothing.${payWaits}`,
  })
  return { task_id: taskId, tries }
}

/**
 * A task was completed: if it is the CURRENT rework task of a failure, the
 * pieces are reworked — no money moves. Anything else is ignored.
 */
export async function onRunReworkTaskCompleted(container: any, taskId: string) {
  const tasks: any = container.resolve(TASKS_MODULE)
  const task: any = await tasks.retrieveTask(taskId).catch(() => null)
  if (!task || task.metadata?.purpose !== RUN_REWORK_TASK_PURPOSE || task.status !== "completed") {
    return { reworked: false as const }
  }
  const failureId = task.metadata?.run_quality_failure_id
  if (!failureId) return { reworked: false as const }
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const done = await pg.raw(
    `update run_quality_failure set status = 'reworked', updated_at = now()
      where id = ? and rework_task_id = ? and status = 'rework' and deleted_at is null
      returning id, partner_id, production_run_id, quantity`,
    [failureId, taskId]
  )
  const row = (done?.rows ?? [])[0]
  if (!row) return { reworked: false as const }
  await notifyMaker(container, {
    partner_id: row.partner_id,
    run_id: row.production_run_id,
    title: "Rework recorded",
    description: `Thanks — the ${row.quantity} reworked piece(s) are recorded. Nothing comes off your pay for them.`,
    key: `run_quality_failure:${failureId}:reworked:${taskId}`,
    whatsapp: `thanks — your ${row.quantity} reworked piece(s) are recorded. Nothing comes off your pay for them.`,
  })
  return { reworked: true as const, failure_id: String(row.id) }
}

/**
 * A maker said "not my fault": staff are told once (the admin feed, keyed by
 * the failure) so they can confirm it or change the fault.
 */
async function alertStaffSelfReportedNotMaker(container: any, failure: any, run: any) {
  try {
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      idempotency_key: `run_quality_failure:${failure.id}:self_not_maker`,
      data: {
        title: `A maker reported ${failure.quantity} failed piece(s) as not their fault`,
        description:
          `Run ${run.id}: "${failure.reason}". Check it — if it was the maker's fault, change the fault on the failure ` +
          `(it then goes to rework), or waive it and record the right count.`,
        metadata: {
          kind: "run_quality_failure_self_not_maker",
          production_run_id: run.id,
          run_quality_failure_id: failure.id,
          partner_id: run.partner_id,
          severity: "warning",
          action_required: true,
        },
      },
    })
  } catch {
    /* best-effort */
  }
}

/**
 * Staff change a failure's fault from "not the maker's" to the maker's — the
 * correction for a maker's own report. One conditional UPDATE, then it goes to
 * rework like any maker-fault failure. (The other way round is a waive.)
 */
export async function setRunQualityFailureFaultToMaker(container: any, failureId: string, actorId: string | null) {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const failure: any = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveRunQualityFailure(failureId)
  // 🔴 A maker's own "not my fault" report does not count against staff's cap
  // (it costs nothing). Once it is the maker's fault it does — so it must fit
  // beside what staff already recorded, or 8 made could carry 16 maker-fault
  // pieces and settle twice what the maker was paid (#3131).
  const done = await withRunFailureLock(container, String(failure.production_run_id), async () => {
    if (failure.fault === "not_maker" && failure.status === "open") await assertFailureFitsRunCap(container, failure)
    return pg.raw(
      `update run_quality_failure
          set fault = 'maker', metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('fault_changed_by', ?::text, 'fault_changed_at', now()::text, 'fault_was', 'not_maker'),
              updated_at = now()
        where id = ? and fault = 'not_maker' and status = 'open' and deleted_at is null
        returning id`,
      [actorId ?? "admin", failureId]
    )
  })
  if (!(done?.rows ?? []).length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Only an open failure recorded as not the maker's fault can be changed to the maker's fault."
    )
  }
  await startRunRework(container, failureId)
  return (await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveRunQualityFailure(failureId)) as any
}

/** Staff waive a failure: nothing moves; an open rework task is cancelled. */
export async function waiveRunQualityFailure(container: any, failureId: string, actorId: string | null) {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const done = await pg.raw(
    `update run_quality_failure set status = 'waived', resolved_at = now(), resolved_by = ?, updated_at = now()
      where id = ? and status in ('open', 'rework', 'reworked') and deleted_at is null
      returning rework_task_id`,
    [actorId, failureId]
  )
  const row = (done?.rows ?? [])[0]
  if (!row) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Only a failure that is not yet settled can be waived.")
  }
  if (row.rework_task_id) {
    await (container.resolve(TASKS_MODULE) as any)
      .updateTasks({ id: row.rework_task_id, status: "cancelled" })
      .catch(() => null)
  }
  return (await (container.resolve(PRODUCTION_RUNS_MODULE) as any).retrieveRunQualityFailure(failureId)) as any
}

export const describeDeduction = (input: { quantity: number; from_held: number; to_credit: number; currency_code?: string | null }) => {
  const parts: string[] = []
  const money = (n: number) => formatMoney(n, input.currency_code)
  if (input.from_held > 0) parts.push(`${money(input.from_held)} from the part of your payout we held`)
  if (input.to_credit > 0) parts.push(`${money(input.to_credit)} recorded as owed (it can come off a later payout)`)
  return `${input.quantity} piece(s) could not be reworked, so ${parts.join(" and ") || "nothing"} ${parts.length ? "is taken" : ""}`.trim()
}
