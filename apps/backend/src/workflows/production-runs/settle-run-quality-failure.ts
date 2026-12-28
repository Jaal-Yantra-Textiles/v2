import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import type { Link } from "@medusajs/modules-sdk"

import { INTERNAL_PAYMENTS_MODULE } from "../../modules/internal_payments"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { TASKS_MODULE } from "../../modules/tasks"
import { listHeldPayoutsForRun } from "../payment_submissions/lib/apply-run-retention"
import { allocateDeduction } from "../payment_submissions/lib/run-retention"
import { assertFailureFitsRunCap, withRunFailureLock } from "./lib/run-quality-failures"

/**
 * #3095 — settle a maker-fault quality failure whose rework failed or was
 * refused (founder 2026-12-27): `quantity × frozen rate` comes off the run's
 * HELD payout first; anything beyond is recorded as OWED — an Open partner
 * credit (`source_type: adjustment`) that staff apply to a later payout or
 * cancel (write off). Nothing is ever taken beyond the held part and what is
 * recorded as owed.
 *
 * A workflow because it writes three records that must agree — the held
 * payout, a credit (+ its partner link), the failure — and a half-done settle
 * would either take money twice or record a debt nobody can trace. Each step
 * undoes itself if a later one fails.
 *
 * Only a held payout still in Draft or Pending is lowered: an Approved or Paid
 * one has committed its money, so the whole cost is recorded as owed instead.
 */

export type SettleRunQualityFailureInput = {
  failure_id: string
  actor_id: string | null
}

const loadFailureStep = createStep(
  "settle-rqf-load",
  async (input: SettleRunQualityFailureInput, { container }) => {
    const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
    const failure: any = await runs.retrieveRunQualityFailure(input.failure_id).catch(() => null)
    if (!failure) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Quality failure ${input.failure_id} not found`)
    if (failure.fault !== "maker") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A failure that is not the maker's fault never costs the maker anything.")
    }
    if (!["open", "rework", "reworked"].includes(String(failure.status))) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This failure is already ${failure.status}.`)
    }
    // Early refusal (nothing to undo yet); re-checked under the lock at the end.
    await assertFailureFitsRunCap(container, failure)
    return new StepResponse({
      id: String(failure.id),
      partner_id: String(failure.partner_id),
      production_run_id: String(failure.production_run_id),
      quantity: Number(failure.quantity),
      amount: Number(failure.amount) || 0,
      currency_code: String(failure.currency_code || "inr"),
      status: String(failure.status),
      rework_task_id: failure.rework_task_id ?? null,
    })
  }
)

type HeldTaken = { submission_id: string; item_id: string; from_held: number; rejected: boolean; prev_status: string } | null

const rawMoney = (n: number) => JSON.stringify({ value: String(n), precision: 20 })

/**
 * 🔴 Two settles at once must not both read the same held amount. Each one
 * lowers the held payout with ONE conditional UPDATE guarded on the total it
 * read (`where total_amount = before and status = before`); the loser finds
 * 0 rows, re-reads and allocates again from what is really left. F1 and F2
 * (₹1,200 each) against ₹1,440 held end as ₹1,200 + ₹240 from held and ₹960
 * owed — never ₹240 left twice.
 */
const deductFromHeldStep = createStep(
  "settle-rqf-deduct-held",
  async (input: { failure: any }, { container }) => {
    const { failure } = input
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

    for (let attempt = 0; attempt < 8; attempt++) {
      const held = (await listHeldPayoutsForRun(container, failure.production_run_id)).filter((s) =>
        ["Draft", "Pending"].includes(String(s.status))
      )
      // Exactly one live held payout, with exactly one line, or nothing is lowered.
      const target = held.length === 1 && (held[0].items || []).length === 1 ? held[0] : null
      const before = target ? Number(target.total_amount) || 0 : 0
      const { from_held, to_credit } = allocateDeduction(failure.amount, before)

      if (!target || !(from_held > 0)) {
        return new StepResponse(
          { from_held: 0, to_credit: allocateDeduction(failure.amount, 0).to_credit, submission_id: null as string | null },
          null as HeldTaken
        )
      }

      const line = target.items[0]
      const status = String(target.status)
      const left = Math.round((before - from_held) * 100) / 100
      const won =
        left > 0
          ? await pg.raw(
              `update payment_submission set total_amount = ?, raw_total_amount = ?, updated_at = now()
                where id = ? and total_amount = ? and status = ? and deleted_at is null returning id`,
              [left, rawMoney(left), target.id, before, status]
            )
          : // Never a 0 line that reads as a real payout: the held part is used
            // up, so the payout is closed, with the reason written on it.
            await pg.raw(
              `update payment_submission set status = 'Rejected', rejection_reason = ?, updated_at = now()
                where id = ? and total_amount = ? and status = ? and deleted_at is null returning id`,
              [
                `The whole held amount (${before}) was used by a quality failure the maker could not rework (${failure.id}).`,
                target.id,
                before,
                status,
              ]
            )
      if (!(won?.rows ?? []).length) continue // someone else moved it first: read again

      if (left > 0) {
        await pg.raw(
          `update payment_submission_item set amount = ?, raw_amount = ?, updated_at = now() where id = ?`,
          [left, rawMoney(left), line.id]
        )
      }
      return new StepResponse(
        { from_held, to_credit, submission_id: String(target.id) },
        { submission_id: String(target.id), item_id: String(line.id), from_held, rejected: !(left > 0), prev_status: status } as HeldTaken
      )
    }
    throw new MedusaError(MedusaError.Types.CONFLICT, "The held payout kept changing while this was settled — try again.")
  },
  // Undo by giving back exactly what was taken (never by writing an old
  // figure, which would erase a deduction another settle made meanwhile).
  async (taken: HeldTaken, { container }) => {
    if (!taken) return
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    if (taken.rejected) {
      await pg.raw(
        `update payment_submission set status = ?, rejection_reason = null, updated_at = now() where id = ? and status = 'Rejected'`,
        [taken.prev_status, taken.submission_id]
      )
      return
    }
    await pg.raw(
      `update payment_submission set total_amount = total_amount + ?,
              raw_total_amount = jsonb_build_object('value', (total_amount + ?)::text, 'precision', 20), updated_at = now()
        where id = ?`,
      [taken.from_held, taken.from_held, taken.submission_id]
    )
    await pg.raw(
      `update payment_submission_item set amount = amount + ?,
              raw_amount = jsonb_build_object('value', (amount + ?)::text, 'precision', 20), updated_at = now()
        where id = ?`,
      [taken.from_held, taken.from_held, taken.item_id]
    )
  }
)

const recordOwedStep = createStep(
  "settle-rqf-record-owed",
  async (input: { failure: any; to_credit: number }, { container }) => {
    if (!(input.to_credit > 0)) return new StepResponse({ credit_id: null as string | null }, null as string | null)
    const service: any = container.resolve(INTERNAL_PAYMENTS_MODULE)
    const created = await service.createPartnerCredits({
      amount: input.to_credit,
      currency_code: input.failure.currency_code,
      source_type: "adjustment",
      reason:
        `Owed for a quality failure the maker could not rework: ${input.failure.quantity} piece(s) on production run ` +
        `${input.failure.production_run_id} (failure ${input.failure.id}), beyond what was held. Apply to a later payout, or cancel to write it off.`,
      metadata: { run_quality_failure_id: input.failure.id, production_run_id: input.failure.production_run_id },
    })
    const credit = Array.isArray(created) ? created[0] : created
    const link = container.resolve(ContainerRegistrationKeys.LINK) as Link
    await link.create({
      ["partner"]: { partner_id: input.failure.partner_id },
      [INTERNAL_PAYMENTS_MODULE]: { partner_credit_id: credit.id },
    } as any)
    return new StepResponse({ credit_id: String(credit.id) }, String(credit.id))
  },
  async (creditId: string | null, { container }) => {
    if (!creditId) return
    const link = container.resolve(ContainerRegistrationKeys.LINK) as Link
    await link
      .dismiss({ [INTERNAL_PAYMENTS_MODULE]: { partner_credit_id: creditId } } as any)
      .catch(() => undefined)
    await (container.resolve(INTERNAL_PAYMENTS_MODULE) as any).deletePartnerCredits([creditId]).catch(() => undefined)
  }
)

const markDeductedStep = createStep(
  "settle-rqf-mark-deducted",
  async (
    input: { failure: any; actor_id: string | null; from_held: number; to_credit: number; submission_id: string | null; credit_id: string | null },
    { container }
  ) => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    // 🔴 One conditional UPDATE: a second settle of the same failure finds it
    // already deducted and the whole workflow is undone. It runs holding the
    // run's failure lock and re-checks the cap: whatever path got here, the
    // pieces settled on a run never exceed what the maker was paid for (#3131).
    const done = await withRunFailureLock(container, input.failure.production_run_id, async () => {
      await assertFailureFitsRunCap(container, input.failure)
      return pg.raw(
      `update run_quality_failure
          set status = 'deducted', deducted_from_submission_id = ?, deducted_from_held = ?, raw_deducted_from_held = ?,
              credit_id = ?, credited_amount = ?, raw_credited_amount = ?, resolved_at = now(), resolved_by = ?, updated_at = now()
        where id = ? and status = ? and deleted_at is null
        returning id`,
      [
        input.submission_id,
        input.from_held,
        JSON.stringify({ value: String(input.from_held), precision: 20 }),
        input.credit_id,
        input.to_credit,
        JSON.stringify({ value: String(input.to_credit), precision: 20 }),
        input.actor_id,
        input.failure.id,
        input.failure.status,
      ]
      )
    })
    if (!(done?.rows ?? []).length) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "This failure was settled or changed by someone else just now.")
    }
    if (input.failure.rework_task_id) {
      await (container.resolve(TASKS_MODULE) as any)
        .updateTasks({ id: input.failure.rework_task_id, status: "cancelled" })
        .catch(() => null)
    }
    return new StepResponse({ ok: true }, { id: input.failure.id, status: input.failure.status })
  },
  async (prev: { id: string; status: string } | undefined, { container }) => {
    if (!prev) return
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(
      `update run_quality_failure set status = ?, deducted_from_submission_id = null, deducted_from_held = null, raw_deducted_from_held = null,
              credit_id = null, credited_amount = null, raw_credited_amount = null, resolved_at = null, resolved_by = null, updated_at = now()
        where id = ? and status = 'deducted'`,
      [prev.status, prev.id]
    )
  }
)

export const settleRunQualityFailureWorkflow = createWorkflow(
  "settle-run-quality-failure",
  (input: SettleRunQualityFailureInput) => {
    const failure = loadFailureStep(input)
    const deducted = deductFromHeldStep({ failure })
    const owed = recordOwedStep(
      transform({ failure, deducted }, ({ failure, deducted }) => ({ failure, to_credit: deducted.to_credit }))
    )
    markDeductedStep(
      transform({ failure, deducted, owed, input }, ({ failure, deducted, owed, input }) => ({
        failure,
        actor_id: input.actor_id,
        from_held: deducted.from_held,
        to_credit: deducted.to_credit,
        submission_id: deducted.submission_id,
        credit_id: owed.credit_id,
      }))
    )
    return new WorkflowResponse(
      transform({ failure, deducted, owed }, ({ failure, deducted, owed }) => ({
        failure_id: failure.id,
        partner_id: failure.partner_id,
        production_run_id: failure.production_run_id,
        quantity: failure.quantity,
        amount: failure.amount,
        from_held: deducted.from_held,
        to_credit: deducted.to_credit,
        held_submission_id: deducted.submission_id,
        credit_id: owed.credit_id,
      }))
    )
  }
)
