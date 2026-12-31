import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { currencyOfRun } from "../../../lib/work-orders/own-currency"
import { assessRunPayout } from "../../production-runs/lib/run-payable"
import { hydrateRunKind } from "../../production-runs/lib/run-kind"
import { listHeldPayoutsForRun } from "./apply-run-retention"
import { splitRetention } from "./run-retention"

/**
 * Re-price the unclaimed DRAFT payouts that were pre-filled from a run, after
 * that run's money has been corrected.
 *
 * ## Why this exists
 *
 * `auto-draft-payment-submission` writes a Draft the moment a run completes,
 * using the figures the partner entered at that moment. Correcting the run
 * afterwards — a produced quantity, an agreed rate, a cost type — changed
 * nothing about that Draft. It kept the old numbers and went on looking
 * authoritative.
 *
 * On production: run `prod_run_01KZWX801S8HBNZ8DYBVNJK5GZ` was drafted at
 * ₹1,190/unit, then its rate was corrected to ₹840 total and its produced
 * quantity from 3 to 1. The Draft still said ₹1,190. Nothing in the system
 * disagreed with it, and a reviewer would have approved a figure that no longer
 * matched the run it came from.
 *
 * 🔴 There is no route that could have fixed it either. A submission has GET
 * and `review`, and `review` refuses anything that is not Pending or
 * Under_Review — so a stale Draft could not be edited, rejected, or discarded
 * through the API at all. Re-pricing it here is the repair AND the prevention.
 *
 * ## Only Draft, and only ever Draft
 *
 * ⚠️ A Draft is system-written and unsubmitted: nobody has claimed it, so
 * re-pricing it takes nothing away from anyone. Every other status is a live
 * claim — a partner has asked for that amount, or it has been approved or paid
 * — and silently rewriting one would change what somebody is owed without them
 * seeing it. Those are left exactly as they are; the correcting admin can
 * reject and re-raise if they need to.
 *
 * Uses `assessRunPayout`, the same function the subscriber drafted with, so a
 * refresh cannot quietly change the BASIS of the figure (it bills ordered, not
 * produced — see `runPayableAmount`). Only the inputs have changed, not the
 * rule.
 *
 * Best-effort by contract: the run correction is already persisted and must
 * never be rolled back because a downstream draft could not be re-priced.
 */
export const refreshUnclaimedDraftPayouts = async (
  scope: any,
  runId: string
): Promise<{ refreshed: string[]; skipped: string[] }> => {
  const refreshed: string[] = []
  const skipped: string[] = []

  const runService: any = scope.resolve("production_runs")
  const run = await runService.retrieveProductionRun(runId)

  // #1877 — see `run-kind.ts`: the rollup guard reads a count that has to be
  // fetched, so a caller that skips this gets no guard at all.
  const payout = assessRunPayout(await hydrateRunKind(scope, run))
  if (!payout.eligible) {
    // No payable figure any more (rate cleared, run reopened). Leaving the
    // Draft alone is safer than zeroing it: a zero payout reads as a decision
    // that the work was worthless, which is exactly the #1564 mistake.
    return { refreshed, skipped }
  }

  const service: any = scope.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const currency = await currencyOfRun(scope, run)

  const items = (await service.listPaymentSubmissionItems(
    { design_id: [String(run.design_id)] },
    { relations: ["submission"] }
  )) as any[]

  /**
   * 🔴 #3095 — the run's payout is split for retention: the pay-now line was
   * lowered by the held share on purpose, so re-pricing it to the run's full
   * figure would pay the held share twice. Instead the PAIR is re-split at the
   * share it was split at — but only while both are untouched Drafts and
   * nothing has been taken from the held part. Anything else is left for a
   * human, and reported.
   */
  const held = await listHeldPayoutsForRun(scope, runId)
  if (held.length) {
    const out = await resplitHeldPair(scope, runId, held, { ...payout, currency }, items || [])
    if (out.ok) refreshed.push(...out.refreshed)
    else skipped.push(...held.map((h: any) => String(h.id)))
    return { refreshed, skipped }
  }

  for (const item of items || []) {
    const claims = (item?.production_run_ids ?? []) as string[]
    if (!Array.isArray(claims) || !claims.includes(runId)) {
      continue
    }

    const status = String(item?.submission?.status || "")
    if (status !== "Draft") {
      // A live claim. Recorded so the caller can say so rather than silently
      // leaving a stale figure in place.
      skipped.push(String(item.submission?.id || item.submission_id || ""))
      continue
    }

    // A line can collapse several runs of one design; re-pricing from a single
    // run would then be wrong. Those are left for a human.
    if (claims.length > 1) {
      skipped.push(String(item.submission?.id || item.submission_id || ""))
      continue
    }

    // The run's currency was corrected: the draft follows it. Not when the draft
    // also pays for something else, which would then be in the wrong currency.
    const submissionId = String(item.submission?.id || item.submission_id || "")
    const siblings = (await service.listPaymentSubmissionItems({ submission_id: submissionId }, {})) as any[]
    const sameCurrency = String(item?.submission?.currency || "inr").toLowerCase() === currency
    if (!sameCurrency && siblings.length !== 1) {
      skipped.push(submissionId)
      continue
    }

    const unchanged =
      sameCurrency &&
      Number(item.amount) === payout.amount &&
      Number(item.quantity) === payout.quantity &&
      (item.unit_amount == null ? null : Number(item.unit_amount)) === payout.unit_amount
    if (unchanged) {
      continue
    }

    await service.updatePaymentSubmissionItems({
      id: item.id,
      amount: payout.amount,
      quantity: payout.quantity,
      unit_amount: payout.unit_amount,
    })

    // The submission total is stored, not derived, so it has to move too — a
    // line and a header that disagree is worse than either being wrong alone.
    if (submissionId) {
      const total = (siblings || []).reduce(
        (sum: number, s: any) =>
          sum + (String(s.id) === String(item.id) ? payout.amount : Number(s.amount) || 0),
        0
      )
      await service.updatePaymentSubmissions({
        id: submissionId,
        total_amount: Math.round(total * 100) / 100,
        currency,
      })
      refreshed.push(submissionId)
    }
  }

  return { refreshed, skipped }
}


/**
 * #3095 — re-split a run's pay-now + held pair at a corrected figure, at the
 * share it was split at. Refuses (ok:false) unless: one held Draft with one
 * line; one pay-now Draft line naming only this run; and the held amount still
 * equals that share of the old figure (no quality failure has taken from it).
 */
const resplitHeldPair = async (
  scope: any,
  runId: string,
  held: any[],
  payout: { amount: number; quantity: number; currency: string },
  items: any[]
): Promise<{ ok: true; refreshed: string[] } | { ok: false }> => {
  if (held.length !== 1 || String(held[0].status) !== "Draft" || (held[0].items || []).length !== 1) {
    return { ok: false }
  }
  const heldSub = held[0]
  const heldLine = heldSub.items[0]
  const bps = Number(heldLine?.cost_breakdown?.retention_bps)
  const fullBefore = Number(heldLine?.cost_breakdown?.full_amount)
  if (!Number.isInteger(bps) || !(bps > 0) || !Number.isFinite(fullBefore)) return { ok: false }
  if (Math.abs(splitRetention(fullBefore, bps).held - Number(heldLine.amount)) > 0.005) return { ok: false }

  const payNowLines = items.filter((i) => {
    const claims = (i?.production_run_ids ?? []) as string[]
    return Array.isArray(claims) && claims.includes(runId)
  })
  if (payNowLines.length !== 1) return { ok: false }
  const line = payNowLines[0]
  if ((line.production_run_ids as string[]).length !== 1 || String(line?.submission?.status) !== "Draft") {
    return { ok: false }
  }

  const service: any = scope.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const payNowId = String(line.submission?.id || line.submission_id || "")
  const siblings = (await service.listPaymentSubmissionItems({ submission_id: payNowId }, {})) as any[]
  const currency = payout.currency
  const sameCurrency = [line.submission, heldSub].every((s) => String(s?.currency || "inr").toLowerCase() === currency)
  if (!sameCurrency && siblings.length !== 1) return { ok: false }

  const { pay_now, held: heldNow } = splitRetention(payout.amount, bps)
  if (
    sameCurrency &&
    Math.abs(Number(line.amount) - pay_now) < 0.005 &&
    Number(line.quantity) === payout.quantity &&
    Math.abs(Number(heldLine.amount) - heldNow) < 0.005
  ) {
    return { ok: true, refreshed: [] }
  }

  const prevBreakdown = (line.cost_breakdown as Record<string, any>) || {}
  await service.updatePaymentSubmissionItems({
    id: line.id,
    amount: pay_now,
    quantity: payout.quantity,
    unit_amount: null,
    cost_breakdown: {
      ...prevBreakdown,
      retention: { ...(prevBreakdown.retention || {}), retention_bps: bps, full_amount: payout.amount, held: heldNow },
    },
  })
  const total = (siblings || []).reduce(
    (sum: number, s: any) => sum + (String(s.id) === String(line.id) ? pay_now : Number(s.amount) || 0),
    0
  )
  await service.updatePaymentSubmissions({ id: payNowId, total_amount: Math.round(total * 100) / 100, currency })

  await service.updatePaymentSubmissionItems({
    id: heldLine.id,
    amount: heldNow,
    cost_breakdown: { ...(heldLine.cost_breakdown || {}), full_amount: payout.amount, pay_now },
  })
  await service.updatePaymentSubmissions({ id: heldSub.id, total_amount: heldNow, currency })
  return { ok: true, refreshed: [payNowId, String(heldSub.id)] }
}
