// What we owe a partner for a completed run, and whether that run should turn
// into a payment submission at all.
//
// `partner_cost_estimate` is stored VERBATIM as the partner typed it, paired
// with `cost_type` — a "per_unit" value is per-unit and a "total" value is a
// total (#456). Every reader multiplies for itself; this is that multiplication,
// in one place, for the payout path.
//
// The multiplier is the ORDERED quantity, not the produced one: partner payout
// bills what was ordered (see the partner cost summary + the unified-order
// dual-write, which both derive the unit price from `run.quantity`). Correcting
// a partner's output figure therefore does NOT move the money — deliberately.

import { isProvenanceRun } from "../../consumption-logs/lib/reconcile-production-consumption"
import { isAggregateRun } from "./run-kind"
import { DYE_JOB_SOURCE } from "../../dye-jobs/lib/dye-job-rules"
import { ESTIMATE_RUN_SOURCE } from "../../design-inquiries/estimate-job-constants"

export type RunForPayout = {
  id?: string
  design_id?: string | null
  partner_id?: string | null
  status?: string | null
  quantity?: number | null
  partner_cost_estimate?: number | null
  cost_type?: "per_unit" | "total" | null
  /** Paid once whatever the pieces (a sample's pattern); part of the agreed total. Callers must FETCH it. */
  fixed_pay?: number | null
  /**
   * Read ONLY to answer "was this run minted by a retail fulfilment" (#1606).
   * ⚠️ Every caller must actually FETCH it — a guard reading a field the query
   * never asked for is dead code that types perfectly.
   */
  metadata?: Record<string, any> | null
  /**
   * #1877 — how many runs name this one as their parent. A run with children is
   * a ROLLUP: its `quantity` is the sum of theirs, and they are each payable in
   * their own right.
   *
   * ⚠️ Not a column. `hydrateRunKind` fills it in, and a caller that forgets
   * gets the pre-#1877 answer rather than a wrong one — see `run-kind.ts`.
   */
  child_run_count?: number | null
  /**
   * Pieces that arrived where they were sent (a maker's estimate-job run only;
   * null until counted). See `estimatePieces`.
   */
  arrived_quantity?: number | null
  /**
   * Pieces the maker handed over (shipped on a courier transfer, counted on a
   * hand-carried one). Paid on this when set. See `estimatePieces`.
   */
  handed_over_quantity?: number | null
}

/**
 * #2028 item 5 — a run the PARTNER commissioned for themselves.
 *
 * `POST /partners/designs/:id/production-runs` lets a partner raise a
 * self-approved run on their own design and stamps
 * `metadata.source: "partner.self_serve"`. Founder's rule (2026-09-13): when a
 * partner executes their own production, the production cost is THEIRS — it is
 * scoped to them and the platform does not record a payment for it.
 *
 * ⚠️ Written in exactly one place (`partners/designs/[designId]/production-runs`)
 * and, until this, read in NONE — so a partner's own job was indistinguishable
 * from work the platform commissioned, and `assessRunPayout` drafted a payout
 * for it on completion like any other run. The marker existed; nothing consulted
 * it.
 *
 * Same shape of guard as `isProvenanceRun`, and it depends on the same thing:
 * every caller must actually FETCH `metadata`.
 */
export const isPartnerSelfServeRun = (
  run: Pick<RunForPayout, "metadata"> | null | undefined
): boolean => run?.metadata?.source === "partner.self_serve"

/**
 * The payable total for a run, or 0 when it has no usable cost.
 */
export const runPayableAmount = (run: RunForPayout | null | undefined): number => {
  const cost = Number(run?.partner_cost_estimate)
  if (!Number.isFinite(cost) || cost <= 0) {
    return 0
  }

  if (run?.cost_type !== "per_unit") {
    return cost
  }

  const ordered = Number(run?.quantity)
  const units = Number.isFinite(ordered) && ordered > 0 ? ordered : 1
  // Money — keep it to two decimals rather than trailing float dust.
  return Math.round(cost * units * 100) / 100
}

/**
 * The PER FINISHED UNIT cost of a run, or 0 when it has no usable cost.
 *
 * The inverse of `runPayableAmount`, and the figure `design.production_cost` /
 * `estimated_cost` are supposed to hold — `workflows/designs/estimate-design-cost.ts`
 * divides a run total back to per-unit for exactly that reason, and its own
 * input docs say "per finished unit".
 *
 * 🔑 `"per_unit"` is the ONLY value that means per-unit. Everything else,
 * **including an absent `cost_type`**, is read as a total. That is the
 * convention `runPayableAmount` and `getActualProductionCostStep` already use;
 * a second interpretation here would let the design disagree with the estimator
 * about what the same run cost.
 */
export const runUnitCost = (run: RunForPayout | null | undefined): number => {
  const cost = Number(run?.partner_cost_estimate)
  if (!Number.isFinite(cost) || cost <= 0) {
    return 0
  }

  if (run?.cost_type === "per_unit") {
    return cost
  }

  const ordered = Number(run?.quantity)
  const units = Number.isFinite(ordered) && ordered > 0 ? ordered : 1
  // What is paid once (a sample's pattern) is not part of what a piece costs.
  return Math.round((Math.max(0, cost - (Number(run?.fixed_pay) || 0)) / units) * 100) / 100
}

/** A maker's run made from an accepted estimate (#2753). Callers must FETCH `metadata`. */
export const isEstimateJobRun = (run: Pick<RunForPayout, "metadata"> | null | undefined): boolean =>
  run?.metadata?.source === ESTIMATE_RUN_SOURCE

const countOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * Founder, 2026-12-28 (#3095): a maker's estimate job is paid for the pieces
 * that ARRIVED, "pay what was made". A fixed-total estimate job used to pay the
 * whole agreed total even when a piece was lost on the way.
 *
 * The count, one source: `arrived_quantity` (the next stage's or the
 * producer's count, written from received transfers); before any count
 * exists, what was MADE (`produced_quantity`); never above what was ordered.
 * Returns null for any run that is not an estimate job, which keeps today's
 * rule there: a total is the agreed total (#1596).
 *
 * Maker-fault QA failures are NOT subtracted here: they come off the held part
 * of the payout afterwards (#3095 retention, failed pieces x rate), so arrived
 * 5 then 1 failed pays for 4, once.
 */
export const estimatePieces = (
  run: (RunForPayout & { produced_quantity?: number | null; rejected_quantity?: number | null }) | null | undefined
): { pieces: number; ordered: number | null; basis: "handed_over" | "arrived" | "produced" | "ordered" } | null => {
  if (!run) return null
  // Founder, 2026-12-28: paid for what the maker HANDED OVER. A piece a
  // courier lost is a transit loss (courier claim or JYT), never the maker's.
  const handedOver = countOrNull(run.handed_over_quantity)
  const arrived = countOrNull(run.arrived_quantity)
  if (!isEstimateJobRun(run) && arrived === null && handedOver === null) return null
  const orderedRaw = Number(run.quantity)
  const ordered = Number.isFinite(orderedRaw) && orderedRaw > 0 ? orderedRaw : null
  const cap = (n: number) => (ordered === null ? n : Math.min(n, ordered))
  if (handedOver !== null) return { pieces: cap(handedOver), ordered, basis: "handed_over" }
  if (arrived !== null) return { pieces: cap(arrived), ordered, basis: "arrived" }
  const produced = countOrNull(run.produced_quantity)
  // A recorded 0 is a count (none were good), not a blank.
  if (produced !== null) return { pieces: cap(produced), ordered, basis: "produced" }
  return { pieces: ordered ?? 1, ordered, basis: "ordered" }
}

/**
 * The share of an estimate job's agreed figure the maker has earned: pieces ÷
 * ordered (1 when the run is not an estimate job or carries no ordered
 * quantity). Used by the payout cap so it agrees with the offer.
 */
export const estimatePieceShare = (
  run: (RunForPayout & { produced_quantity?: number | null; rejected_quantity?: number | null }) | null | undefined
): number => {
  const p = estimatePieces(run)
  if (!p || !p.ordered) return 1
  return Math.max(0, Math.min(1, p.pieces / p.ordered))
}

/**
 * What `payable-runs` OFFERS for one run — the figure an operator reads on the
 * screen and then acts on.
 *
 * 🔴 Extracted because the offer screen and the create path were two different
 * pricers over one run (#1616). `payable-runs` offered ₹810 for the Princess
 * Highway run; creating the submission for that exact run, naming it in
 * `production_run_ids`, wrote ₹1,056.40 — the DESIGN's `estimated_cost`, +30%.
 * A figure an operator reads is not the figure that gets written, and the
 * created Draft looks authoritative either way.
 *
 * ⚠️ The quantity is PRODUCED where output was recorded, ordered otherwise,
 * and never above what was ordered (#1676) —
 * which is deliberately NOT `runPayableAmount`'s multiplier. That function
 * bills the ordered quantity (#456, and the unified-order dual-write depends on
 * it); this one bills what the screen offers. The two answer different
 * questions and the difference is stated in `quantity_basis` rather than
 * papered over.
 */
export type RunPayableOffer = {
  /**
   * The rate per finished unit.
   *
   * ⚠️ For a `total` run this is DERIVED for display — `unit_is_derived` says
   * so — and `unit_amount * quantity` deliberately does NOT reproduce `amount`.
   * Read `amount` for the money; read this only to show a rate.
   */
  unit_amount: number
  /** Whether `unit_amount` was computed rather than agreed. */
  unit_is_derived: boolean
  /**
   * Units billed — produced where recorded (a recorded 0 is 0), else ordered;
   * never above the ordered quantity, which is the ceiling the write guard
   * enforces (#1676).
   */
  quantity: number
  quantity_basis: "produced" | "ordered" | "arrived" | "handed_over"
  /**
   * What is owed.
   *
   * 🔴 For `cost_type: "total"` this is the agreed total VERBATIM. It is not
   * `unit_amount * quantity`: dividing a total by the ordered quantity and
   * re-multiplying by the produced one silently RE-PRICES the job. On a real
   * run — ₹10,000 agreed, 9 ordered, 7 made — that arithmetic billed ₹7,777.77,
   * a 22% cut nobody decided, and even when ordered equalled produced it lost a
   * paisa to rounding (₹9,999.99). The total was the price for the job; a
   * shortfall in output is a conversation, not an automatic discount. (#1596)
   */
  amount: number
  /**
   * Whether the RUN carries an agreed rate.
   *
   * ⚠️ NOT "can this be paid". A run with no agreed rate is not a zero-value
   * payout and it is not unpayable — it is a run whose price was never written
   * down, and someone who knows what was agreed must still be able to type it.
   */
  payable: boolean
}

export const runPayableOffer = (
  run: RunForPayout & { produced_quantity?: number | null; rejected_quantity?: number | null }
): RunPayableOffer => {
  // Only a count never recorded falls back to ordered: 0 good of 10 pays for 0.
  const produced = countOrNull(run?.produced_quantity)
  const ordered = Number(run?.quantity)
  const hasOrdered = Number.isFinite(ordered) && ordered > 0
  const offered = produced ?? (hasOrdered ? ordered : 1)
  /**
   * 🔴 Never more than was ORDERED (#1676).
   *
   * The offer is what an operator reads and then acts on, and from #1676 the
   * write guard refuses a claim above the run's agreed quantity — including
   * the run's very first claim. Offering the produced figure unclamped would
   * put a number on the screen that `create` then rejects, which is the exact
   * defect `runPayableOffer` was extracted to prevent (#1616): a figure an
   * operator reads must be the figure that gets written.
   *
   * A run that genuinely overproduced is not being cheated silently — the row
   * still prints `produced_quantity` beside this, and the honest routes are to
   * correct the ordered quantity (an audited edit) or to run open-ended. A run
   * with NO agreed quantity has no `ordered` to clamp against, so it offers
   * what was made.
   */
  const generalQuantity = hasOrdered ? Math.min(offered, ordered) : offered
  /** Honest about the clamp: a produced figure cut back to ordered IS ordered. */
  const generalBasis: "produced" | "ordered" =
    produced !== null && generalQuantity === produced ? "produced" : "ordered"
  // An estimate job counts what ARRIVED once it is counted (founder, 2026-12-28).
  const piecesForJob = estimatePieces(run)
  const quantity = piecesForJob ? piecesForJob.pieces : generalQuantity
  const quantity_basis: "produced" | "ordered" | "arrived" | "handed_over" = piecesForJob ? piecesForJob.basis : generalBasis

  const agreed = Number(run?.partner_cost_estimate)
  const hasAgreed = Number.isFinite(agreed) && agreed > 0

  /**
   * 🔑 `"per_unit"` is the ONLY value meaning per-unit; everything else,
   * including an absent `cost_type`, is a TOTAL. Same convention as
   * `runPayableAmount` and `runUnitCost`.
   */
  const isPerUnit = run?.cost_type === "per_unit"

  if (!hasAgreed) {
    return {
      unit_amount: 0,
      unit_is_derived: false,
      quantity,
      quantity_basis,
      amount: 0,
      payable: false,
    }
  }

  if (isPerUnit) {
    // A rate the partner typed. Multiplying it by what they made is the whole
    // meaning of "per unit".
    return {
      unit_amount: agreed,
      unit_is_derived: false,
      quantity,
      quantity_basis,
      amount: Math.round(agreed * quantity * 100) / 100,
      payable: true,
    }
  }

  /**
   * A TOTAL. The agreed figure stands verbatim — see `amount` above for why
   * dividing and re-multiplying it is a silent re-pricing. The per-unit figure
   * is derived purely so a screen can show a rate, and is flagged as such
   * because `unit_amount * quantity` will not reproduce `amount`.
   */
  if (piecesForJob && piecesForJob.ordered) {
    /**
     * A fixed-total ESTIMATE job (founder, 2026-12-28): paid for the pieces
     * that arrived. ₹9,000 for 6 with 5 arrived is ₹7,500. The rate shown is
     * the agreed total over the ORDERED pieces, still flagged derived.
     */
    const fixed = Math.min(agreed, countOrNull(run?.fixed_pay) ?? 0)
    const rate = (agreed - fixed) / piecesForJob.ordered
    return {
      unit_amount: Math.round(rate * 100) / 100,
      unit_is_derived: true,
      quantity,
      quantity_basis,
      amount: Math.round((fixed + (agreed - fixed) * (quantity / piecesForJob.ordered)) * 100) / 100,
      payable: true,
    }
  }

  return {
    unit_amount: Math.round((agreed / Math.max(quantity, 1)) * 100) / 100,
    unit_is_derived: true,
    quantity,
    quantity_basis,
    amount: agreed,
    payable: true,
  }
}

/**
 * What a payout line naming one or more runs bills, priced from THE RUNS.
 *
 * Returns `null` when no claimed run carries an agreed rate — the caller then
 * falls back to whatever it did before. Pricing a rate-less run from the design
 * is the silent substitution `payable-runs` already refuses ("a suggestion,
 * never a price"), but refusing outright here would block the documented flow
 * of billing a run whose price was agreed off-system, so the fallback stays and
 * says which basis it used.
 *
 * 🔴 `unit_amount` is null when the claimed runs carry DIFFERENT rates. There
 * is no single rate behind such a line, and dividing the total back out would
 * invent one — the same reason a typed total records no rate.
 */
export const resolveRunLinePrice = (
  runs: Array<RunForPayout & { produced_quantity?: number | null }>
): { amount: number; quantity: number; unit_amount: number | null } | null => {
  const offers = (runs || []).map(runPayableOffer).filter((o) => o.payable)
  if (!offers.length) return null

  const amount =
    Math.round(offers.reduce((acc, o) => acc + o.amount, 0) * 100) / 100
  const quantity = offers.reduce((acc, o) => acc + o.quantity, 0)

  /**
   * 🔴 A DERIVED rate is not recorded on the line.
   *
   * `payment_submission_item.unit_amount` means "the rate the total was built
   * from" — and for a `total` run the total was not built from a rate, it WAS
   * the agreed figure. Writing 1428.57 there would state a price nobody agreed
   * to, and a reader multiplying it by 7 would get ₹9,999.99 against a line of
   * ₹10,000. Null is the honest value; the screen can still show a derived rate
   * from `runPayableOffer` without it being written down as fact. (#1596)
   */
  const rates = new Set(offers.map((o) => o.unit_amount))
  const anyDerived = offers.some((o) => o.unit_is_derived)
  const unit_amount = !anyDerived && rates.size === 1 ? offers[0].unit_amount : null

  return { amount, quantity, unit_amount }
}

export type PayoutEligibility =
  | {
      eligible: true
      /** Null only for a dye job (#2766): work on fabric, paid on a run line. */
      design_id: string | null
      partner_id: string
      /** What the run is worth in total — already multiplied. */
      amount: number
      /** Units the total covers (made, capped at ordered), and the AGREED rate
       *  per unit so a payment line can say "9 x 850" instead of a bare 7650.
       *  `unit_amount` is null for a total: there is no agreed rate behind it. */
      quantity: number
      unit_amount: number | null
    }
  | { eligible: false; reason: string }

/**
 * Whether a completed run can be turned into a draft payment submission.
 *
 * Deliberately strict and silent: this runs off an event for every completion,
 * so anything it can't bill confidently is skipped with a reason rather than
 * guessed at. In particular a run with no cost entered is NOT a zero-value
 * submission — it's a run whose price hasn't been agreed yet.
 */
export const assessRunPayout = (
  run: RunForPayout | null | undefined
): PayoutEligibility => {
  if (!run) {
    return { eligible: false, reason: "run_not_found" }
  }
  if (String(run.status || "") !== "completed") {
    return { eligible: false, reason: "run_not_completed" }
  }
  // #2766 — a dye job is work on fabric, not on a design; its pay is agreed
  // up front (rate × metres sent + batch fee) and approval waits on a check.
  if (!run.design_id && run.metadata?.source !== DYE_JOB_SOURCE) {
    return { eligible: false, reason: "no_design" }
  }
  if (!run.partner_id) {
    return { eligible: false, reason: "no_partner" }
  }

  /**
   * A run born from a retail fulfilment shipped from stock: no shop-floor
   * work, no consumption, no labour to pay for. Counting it invents labour,
   * exactly as `reconcileDesigns` refuses to let it invent material (#1123).
   *
   * Defensive today rather than load-bearing: `complete-provenance-run`
   * deliberately emits no `production_run.completed`, so no auto-draft
   * currently reaches this for one. If that ever changes, this is what stops a
   * phantom payout appearing with no guard in the way. #1606
   */
  if (isProvenanceRun(run)) {
    return { eligible: false, reason: "provenance_run" }
  }

  /**
   * A partner's OWN production is not a platform payable (#2028 item 5).
   *
   * The platform pays for work it commissioned. A run the partner raised
   * themselves, on their own design, carries a cost that is theirs to bear —
   * so completing it must not auto-draft a payout in the platform's name.
   *
   * ⚠️ Ordered AFTER `provenance_run` and BEFORE the cost checks, for the same
   * reason the rollup guard is: a self-serve run that HAS a cost must be
   * refused for whose work it is, not incidentally for the money on it. The
   * reason a caller logs should stay true the day the field is filled in.
   */
  if (isPartnerSelfServeRun(run)) {
    return { eligible: false, reason: "partner_self_serve" }
  }

  /**
   * A ROLLUP is a heading over other runs, not a job (#1877). Its `quantity` is
   * the SUM of its children's, and each of those children is payable in its own
   * right — so billing the parent too pays the partner for the sum AND for
   * every part of it.
   *
   * Measured on prod (#1871) and again on the local database while writing
   * this (398 runs, 22 parents, 0 of them priced): no parent carries a
   * `partner_cost_estimate` at any status, so this has never fired. That is the whole problem — the only
   * thing standing between the platform and a double payout was an ABSENCE.
   * One admin typing a cost into a parent's drawer, or any path that propagates
   * costs down a bundle, removes it. `runPayableAmount` would then bill the
   * summed quantity on top of the children that already billed their share.
   *
   * ⚠️ Ordered BEFORE the `no_cost` check deliberately: a parent that acquires
   * a cost must be refused for being a parent, not incidentally for having no
   * money on it. The reason a caller logs should survive the day someone fills
   * that field in.
   */
  if (isAggregateRun(run)) {
    return { eligible: false, reason: "aggregate_run" }
  }

  /**
   * 🔴 #3095 — the SAME figure `payable-runs` offers: what was made, never
   * more than was ordered; a total stays the agreed total.
   *
   * This used to bill the ORDERED quantity (`runPayableAmount`), so a run of
   * 10 that made 8 drafted ₹12,000 while the payable screen said ₹9,600 —
   * the draft paid for pieces that were never made. Founder, 2026-12-27: pay
   * is for what was made. `produced_quantity` already excludes the pieces
   * rejected during the run (they are reported beside it), so nothing more is
   * subtracted here. `runPayableAmount` itself is unchanged: the unified-order
   * projection still reads the ordered figure.
   */
  const offer = runPayableOffer(run as RunForPayout & { produced_quantity?: number | null })
  if (!offer.payable || offer.amount <= 0) {
    return { eligible: false, reason: "no_cost" }
  }
  const amount = offer.amount
  const quantity = offer.quantity
  /**
   * A rate only when one was AGREED (per unit). For a total the rate would be
   * derived, and writing it down states a price nobody agreed to: ₹10,000 over
   * 9 pieces is 1,111.11 × 9 = ₹9,999.99 against a line of ₹10,000 (#1596).
   */
  const unit_amount = offer.unit_is_derived ? null : offer.unit_amount

  return {
    eligible: true,
    design_id: run.design_id ? String(run.design_id) : null,
    partner_id: String(run.partner_id),
    amount,
    quantity,
    unit_amount,
  }
}
