import type { MedusaContainer } from "@medusajs/framework/types"

import { PARTNER_MODULE } from "../../../modules/partner"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { PRODUCTION_POLICY_MODULE } from "../../../modules/production_policy"
import { mergeRetentionPolicy } from "../../../modules/production_policy/policy-config"
import {
  heldUntilFrom,
  resolveRetentionBps,
  retentionAppliesToRun,
  splitRetention,
} from "./run-retention"

/**
 * #3095 — the held payouts of a run that still matter (any status but
 * Rejected). Normally one; a list so a caller can refuse an ambiguous state
 * instead of picking one.
 */
export const listHeldPayoutsForRun = async (
  container: MedusaContainer,
  runId: string
): Promise<any[]> => {
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const rows = (await service.listPaymentSubmissions(
    { held_for_run_id: runId, hold_reason: "retention" },
    { relations: ["items"] }
  )) as any[]
  return (rows || []).filter((s) => String(s.status) !== "Rejected")
}

/** The retention share for a maker, in bps: their own, else the policy's. */
export const retentionBpsForPartner = async (
  container: MedusaContainer,
  partnerId: string
): Promise<{ bps: number; hold_days: number }> => {
  const policyService: any = container.resolve(PRODUCTION_POLICY_MODULE)
  const config = await policyService.getPolicyConfig()
  const policy = mergeRetentionPolicy(config?.retention)

  let partnerBps: number | null = null
  try {
      const partner: any = await (container.resolve(PARTNER_MODULE) as any).retrievePartner(partnerId, {
        select: ["id", "payout_retention_bps"],
      })
      partnerBps = partner?.payout_retention_bps ?? null
    } catch {
      // An unreadable partner falls back to the policy default — the safe side
      // is to hold, never to pay out what quality may yet claim.
    }
    return { bps: resolveRetentionBps(partnerBps, policy.default_bps), hold_days: policy.hold_days }
  }

  export type RetentionOutcome =
    | { applied: false; reason: string }
    | { applied: true; bps: number; pay_now: number; held: number; held_submission_id: string; held_until: Date }

  /**
   * Split a freshly auto-drafted run payout: lower its run line to the pay-now
   * figure and draft the held part beside it.
   *
   * Only ever called right after the auto-draft created `payNowSubmissionId`,
   * while it is a Draft nobody has touched. Idempotent by asking: a run that
   * already has a held payout is left alone.
   */
  export const applyRunRetention = async (
    container: MedusaContainer,
    input: {
      run: any
      runId: string
      partnerId: string
      payNowSubmissionId: string
      source: string
      now?: Date
    }
  ): Promise<RetentionOutcome> => {
    const { run, runId, partnerId, payNowSubmissionId } = input
    const now = input.now ?? new Date()

    if (!retentionAppliesToRun(run)) return { applied: false, reason: "not_applicable" }
    if ((await listHeldPayoutsForRun(container, runId)).length) {
      return { applied: false, reason: "already_held" }
    }

    const { bps, hold_days } = await retentionBpsForPartner(container, partnerId)
    if (!(bps > 0)) return { applied: false, reason: "trusted" }

    const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
    const [payNow] = (await service.listPaymentSubmissions(
      { id: [payNowSubmissionId] },
      { relations: ["items"] }
    )) as any[]
    if (!payNow || String(payNow.status) !== "Draft") {
      return { applied: false, reason: "pay_now_not_draft" }
    }

    const items = (payNow.items || []) as any[]
    const runLines = items.filter(
      (i) => Array.isArray(i.production_run_ids) && i.production_run_ids.includes(runId)
    )
    // One line, naming only this run: anything else is a payout this function
    // did not make, and re-pricing it would be a guess.
    if (runLines.length !== 1 || runLines[0].production_run_ids.length !== 1) {
      return { applied: false, reason: "ambiguous_line" }
    }
    const line = runLines[0]
    const full = Number(line.amount)
    const { pay_now, held } = splitRetention(full, bps)
    if (!(held > 0) || !(pay_now >= 0)) return { applied: false, reason: "nothing_to_hold" }

    const held_until = heldUntilFrom(now, hold_days)
    const pct = bps / 100

    const created = await service.createPaymentSubmissions({
      partner_id: partnerId,
      status: "Draft",
      total_amount: held,
      currency: payNow.currency || "inr",
      hold_reason: "retention",
      held_until,
      held_for_run_id: runId,
      notes:
        `Held part (${pct}%) of the payout for production run ${runId}. ` +
        `Released after ${held_until.toISOString().slice(0, 10)} if no quality failure that is the maker's fault is still open.`,
      metadata: {
        auto_drafted: true,
        source: input.source,
        production_run_id: runId,
        pay_now_submission_id: payNowSubmissionId,
      },
    })
    const heldSubmission = Array.isArray(created) ? created[0] : created
  try {
    await service.createPaymentSubmissionItems({
      submission_id: heldSubmission.id,
      source_type: "retention",
      design_id: null,
      design_name: line.design_name ?? null,
      amount: held,
      quantity: 1,
      unit_amount: null,
      production_run_ids: [],
      // Not run output: the pay-now line on the sibling payout claims the run.
      run_provenance: "no_run",
      cost_breakdown: {
        source: "retention",
        production_run_id: runId,
        retention_bps: bps,
        full_amount: full,
        pay_now,
        pay_now_submission_id: payNowSubmissionId,
      },
    })

    // The pay-now line keeps its quantity (it still claims the pieces); its
    // amount drops to the pay-now share. The per-piece rate no longer
    // reproduces the amount, so it is cleared rather than left to mislead —
    // the full figure and the held share are written beside it.
    await service.updatePaymentSubmissionItems({
      id: line.id,
      amount: pay_now,
      unit_amount: null,
      cost_breakdown: {
        ...((line.cost_breakdown as Record<string, unknown>) || {}),
        retention: {
          retention_bps: bps,
          full_amount: full,
          unit_amount: line.unit_amount == null ? null : Number(line.unit_amount),
          held,
          held_submission_id: heldSubmission.id,
        },
      },
    })
    const total = items.reduce(
      (sum, i) => sum + (String(i.id) === String(line.id) ? pay_now : Number(i.amount) || 0),
      0
    )
    await service.updatePaymentSubmissions({
      id: payNowSubmissionId,
      total_amount: Math.round(total * 100) / 100,
    })
  } catch (e) {
    // 🔴 Never leave the held payout standing beside an unlowered pay-now
    // payout — together they would pay the held share twice. Undo both.
    await service
      .updatePaymentSubmissionItems({
        id: line.id,
        amount: full,
        unit_amount: line.unit_amount ?? null,
        cost_breakdown: line.cost_breakdown ?? null,
      })
      .catch(() => undefined)
    await service
      .updatePaymentSubmissions({ id: payNowSubmissionId, total_amount: Number(payNow.total_amount) })
      .catch(() => undefined)
    await service.deletePaymentSubmissions([heldSubmission.id]).catch(() => undefined)
    throw e
  }

  return { applied: true, bps, pay_now, held, held_submission_id: heldSubmission.id, held_until }
}

/** The held payouts split off a pay-now payout, read off its lines' `cost_breakdown.retention`. */
export const heldTwinIdsOf = (payNowItems: any[] | null | undefined): string[] => [
  ...new Set(
    (payNowItems || [])
      .map((i) => (i?.cost_breakdown as any)?.retention?.held_submission_id)
      .filter(Boolean)
      .map(String)
  ),
]

export type HeldTwinUndo = Array<{ id: string; status: string; rejection_reason: string | null }>

/**
 * 🔴 #3095 — the held part goes with its pay-now half. When a pay-now payout is
 * rejected or deleted, a held twin still in Draft or Pending is Rejected with
 * it, so the run is billed afresh as ONE figure and the held part can never be
 * released on top of a replacement. A twin already Approved or Paid stays: its
 * money moved, and its line keeps the run claimed (see `priorRunLineFromItem`).
 */
export const rejectHeldTwins = async (
  container: MedusaContainer,
  payNowSubmissionId: string,
  reason: string
): Promise<HeldTwinUndo> => {
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const items = (await service.listPaymentSubmissionItems({ submission_id: [payNowSubmissionId] })) as any[]
  const ids = heldTwinIdsOf(items)
  if (!ids.length) return []
  const twins = (await service.listPaymentSubmissions({ id: ids, hold_reason: "retention" })) as any[]
  const undo: HeldTwinUndo = []
  for (const twin of twins || []) {
    if (!["Draft", "Pending"].includes(String(twin.status))) continue
    undo.push({ id: String(twin.id), status: String(twin.status), rejection_reason: twin.rejection_reason ?? null })
    await service.updatePaymentSubmissions({ id: twin.id, status: "Rejected", rejection_reason: reason })
  }
  return undo
}

export const restoreHeldTwins = async (container: MedusaContainer, undo: HeldTwinUndo | null | undefined) => {
  if (!undo?.length) return
  const service: any = container.resolve(PAYMENT_SUBMISSIONS_MODULE)
  for (const u of undo) {
    await service.updatePaymentSubmissions({ id: u.id, status: u.status, rejection_reason: u.rejection_reason })
  }
}
