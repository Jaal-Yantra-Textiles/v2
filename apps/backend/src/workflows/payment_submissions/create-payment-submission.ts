import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { LinkDefinition } from "@medusajs/framework/types"
import type { IEventBusModuleService } from "@medusajs/types"
import type { Link } from "@medusajs/modules-sdk"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../modules/payment_submissions"
import {
  designsBilledWithoutRunEvidence,
  runlessResubmitMessage,
} from "./lib/run-evidence-guard"
import {
  designsBlockedByOpenClaims,
  designOpenClaimsMessage,
} from "./lib/design-open-claims"
import {
  assessRunClaims,
  listPartnerRunTallies,
  requestedRunQuantities,
  runsOverclaimedMessage,
} from "./lib/run-claims"
import {
  assessInventoryOrderClaims,
  inventoryOrdersAlreadyClaimedMessage,
  listPartnerClaims,
} from "./lib/run-claims"
import {
  convertAmount,
  normaliseCurrency,
  resolveSubmissionCurrency,
  withConversion,
} from "./lib/submission-currency"
import { fetchExchangeRate } from "../../lib/fx/exchange-rate"
import { resolveRunLineAmount } from "./lib/run-line-amount"
import {
  assertBreakdownMatchesTotal,
  foldRateBreakdown,
  type RateSlice,
} from "./lib/rate-breakdown"
import {
  describeInventoryOrderValue,
  valueInventoryOrderByReceipts,
} from "./lib/inventory-order-value"
import { listPayableDropshipShipments } from "../../lib/dropship-supplier-pay"
import { listStoreSaleSettlements } from "../../lib/seller-store-settlement"
import { acquireLockStep, releaseLockStep } from "@medusajs/medusa/core-flows"
import {
  INVENTORY_CLAIM_LOCK,
  inventoryClaimLockKey,
} from "./lib/inventory-claim-guard"
import { orderBillableOffer } from "../../modules/inventory_orders/lib/payment-terms"
import {
  resolveRunLinePrice,
  runPayableOffer,
  type RunForPayout,
} from "../production-runs/lib/run-payable"
import { PARTNER_MODULE } from "../../modules/partner"
import { DESIGN_MODULE } from "../../modules/designs"
import { TASKS_MODULE } from "../../modules/tasks"
import designPartnersLink from "../../links/design-partners-link"
import submissionDesignsLink from "../../links/submission-designs-link"
import submissionTasksLink from "../../links/submission-tasks-link"
import partnerTaskLink from "../../links/partner-task"
import {
  taskPayableVerdict,
} from "./lib/task-payable"
import PaymentSubmissionsService from "../../modules/payment_submissions/service"

export type CreatePaymentSubmissionInput = {
  partner_id: string
  design_ids: string[]
  task_ids?: string[]
  notes?: string
  documents?: Array<{ id?: string; url: string; filename?: string; mimeType?: string }>
  /**
   * ⚠️ Free-form, and NOT where the money lives any more.
   *
   * The four fields below used to reach this workflow only through here, and
   * every route validates `metadata` as `z.record(z.string(), z.any())` — which
   * accepts anything. `design_quantities` and `design_quantites` both validated
   * cleanly, and the typo fell through to "absent means 1" and billed a
   * per-unit rate once (#1554 by spelling mistake, #1557).
   *
   * Reading them off `metadata` is kept ONLY as a fallback for callers that
   * still post that way; the typed fields win outright. See `moneyOf` below.
   */
  metadata?: Record<string, any>
  /**
   * What the caller is asking to be paid, as typed inputs rather than blob keys.
   *
   * 🔑 These are the contract now. Each corresponds to a `metadata.design_*`
   * key the workflow used to read, and an explicit field REPLACES the whole
   * corresponding map rather than merging key-by-key — a caller that sends
   * `quantities` must not still be overridden by a stale blob it never wrote.
   */
  /** Units billed per design. Absent means 1. */
  quantities?: Record<string, number>
  /** Agreed rate per unit, per design. Beats the design's stored cost. */
  unit_amounts?: Record<string, number>
  /** Typed line TOTAL per design. Wins outright; never multiplied by quantity. */
  cost_overrides?: Record<string, number>
  /** Typed line total per task. */
  task_cost_overrides?: Record<string, number>
  /**
   * Per-piece prices within one design's line, keyed by design id (#1596).
   *
   * ⚠️ Typed only — never read from `metadata`. It has no legacy caller, so it
   * never touches the untyped channel at all.
   */
  rate_breakdown?: Record<string, RateSlice[]>
  /**
   * The status the submission lands in. "Pending" (the default) is a partner
   * saying "pay me for this". "Draft" is the system pre-filling one FOR the
   * partner — see `require_design_status` — which they then review and submit.
   */
  status?: "Draft" | "Pending"
  /**
   * Whether the design's own status must be Approved / Commerce_Ready.
   *
   * Default true: a partner submitting by hand is asserting the design work is
   * finished, and the design status is the check on that assertion.
   *
   * The run-completion auto-draft passes false, because there the proof of
   * finished work is the COMPLETED PRODUCTION RUN itself — and completion sets
   * the design to Technical_Review, so a status check would reject every single
   * auto-draft. Only the auto path may set this; the partner-facing route never
   * does.
   */
  require_design_status?: boolean
  /**
   * Which completed production runs each design line pays for, keyed by design
   * id. Optional — a hand-picked design line has no run behind it and stays
   * exactly as it is today.
   *
   * 🔴 A typed input, never `metadata`. This is what stops the same finished
   * run being paid for twice, and a guard that reads an untyped blob is one
   * spelling mistake away from reading nothing at all (#1557).
   */
  production_run_ids?: Record<string, string[]>
  /**
   * What the payout is denominated in. Absent means the partner's own
   * `currency_code`, and `inr` if they have none — see
   * `lib/submission-currency`, which owns that precedence.
   *
   * ⚠️ This is the currency of the SUBMISSION, not of its sources. A line
   * priced in another currency is converted into this one at an FX rate that
   * is recorded on the line, never applied silently.
   */
  currency?: string
  /**
   * Payout lines sourced from production RUNS directly (#1612).
   *
   * Each entry becomes ONE line claiming the runs it names. Grouping is the
   * caller's: the seven runs behind retail order #79 are one payout of ₹8,974,
   * not seven of ₹1,282, because that is how the money actually moved.
   *
   * 🔑 This is the only expression available for a run with `design_id: null`
   * — a run minted from `order.fulfillment_created` is not design-backed and
   * never will be.
   */
  run_lines?: Array<{
    run_ids: string[]
    /** An explicit line TOTAL. Usually required — see `lib/run-line-amount`. */
    amount?: number
    quantity?: number
    /** The commissioning retail order, denormalised onto the line (#1598). */
    order_id?: string
    /** What the line is called on a payout a partner reads. */
    label?: string
    /** The currency `amount` is stated in, if not the submission's. */
    currency?: string
  }>
  /**
   * Payout lines sourced from INVENTORY ORDERS — material we bought.
   *
   * The amount is DERIVED from what was actually received unless overridden:
   * a `Partial` order's `total_price` is what was ordered, not what is owed.
   * See `lib/inventory-order-value`.
   */
  inventory_order_lines?: Array<{
    inventory_order_id: string
    amount?: number
    currency?: string
    /**
     * #2817 — ADMIN ONLY: the money was already paid ahead of the order's
     * terms. Lifts the before-delivery limit to the ordered total; requires
     * an explicit `amount`. The note is kept on the line.
     */
    paid_ahead_note?: string
  }>
  /**
   * #2732 — drop-ship orders this partner SHIPPED for a producer's store.
   * The amount defaults to what is still payable (`lib/dropship-supplier-pay`);
   * a stated amount may be lower (a tranche) but never higher.
   */
  dropship_lines?: Array<{
    order_id: string
    amount?: number
  }>
  /**
   * Sales on the partner's OWN store that JYT collected: the seller's share
   * (`lib/seller-store-settlement`), payable 7 days after delivery. A stated
   * amount may be lower than what is owed, never higher.
   */
  store_sale_lines?: Array<{
    order_id: string
    amount?: number
  }>
}

type ValidatedDesign = {
  id: string
  name: string
  /** What this line bills IN TOTAL. Always `unit_amount * quantity` when both are set. */
  estimated_cost: number
  /** Units billed. 1 unless the caller said otherwise — see `design_quantities`. */
  quantity: number
  /**
   * The per-unit rate the total was built from, or null when the total was
   * typed directly (a cost override) and there is no recorded rate to show.
   */
  unit_amount: number | null
  cost_breakdown: Record<string, unknown> | null
  /** The completed run ids this line pays for, or null when it came from none. */
  production_run_ids: string[] | null
  /**
   * Per-piece price bands, when the caller stated them (#1596). Null on every
   * ordinary line, which is 20 of the 21 production lines.
   */
  rate_breakdown: RateSlice[] | null
}

type ValidatedTask = {
  id: string
  title: string
  amount: number
  cost_breakdown: Record<string, unknown> | null
}

type DesignGraphResult = {
  id: string
  name: string
  status: string
  estimated_cost: number | null
  cost_breakdown: Record<string, unknown> | null
}

type TaskGraphResult = {
  id: string
  title: string
  status: string
  estimated_cost: number | null
  actual_cost: number | null
  cost_currency: string | null
  cost_type: string | null
}

type ProductionRunGraphResult = {
  id: string
  design_id: string | null
  partner_id: string | null
  status: string | null
}

type DesignPartnerLinkResult = {
  design_id: string
  partner_id: string
}

type PartnerTaskLinkResult = {
  partner_id: string
  task_id: string
}

type SubmissionDesignLinkResult = {
  design_id: string
  payment_submission?: { status: string } | null
}

type SubmissionTaskLinkResult = {
  task_id: string
  payment_submission?: { status: string } | null
}

// Partner-entered amounts from the submission form (metadata.design_cost_overrides /
// metadata.task_cost_overrides). A positive override satisfies the cost requirement
// and becomes the submitted amount even when the design/task has no stored cost.
const sanitizeCostOverrides = (raw: unknown): Record<string, number> => {
  const out: Record<string, number> = {}
  if (raw && typeof raw === "object") {
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      const amount = Number(value)
      if (Number.isFinite(amount) && amount > 0) {
        out[id] = amount
      }
    }
  }
  return out
}

/**
 * Units billed per design (`metadata.design_quantities`).
 *
 * 🔴 Why this exists: `design.estimated_cost` / `production_cost` are PER
 * FINISHED UNIT — `workflows/designs/estimate-design-cost.ts` divides a run
 * total back to per-unit precisely because that is what the column means. This
 * workflow used that per-unit figure as the entire line amount, so a design
 * costed at 850/unit and produced nine times billed 850. (#1554)
 *
 * ⚠️ Absent means **1**, never "derive it". Defaulting to a derived quantity
 * would silently re-price every existing caller, and over-paying a partner is
 * harder to undo than under-paying them: the caller that knows the run says how
 * many, and one that does not gets exactly today's behaviour.
 *
 * A non-positive or non-finite value is dropped rather than clamped — the same
 * rule the cost overrides use, so "0" cannot quietly zero a line.
 */
export const sanitizeQuantities = (raw: unknown): Record<string, number> => {
  const out: Record<string, number> = {}
  if (raw && typeof raw === "object") {
    for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
      const qty = Number(value)
      if (Number.isFinite(qty) && qty > 0) {
        out[id] = qty
      }
    }
  }
  return out
}

/**
 * PURE: what one design-sourced line bills, and how it got there.
 *
 * Precedence, and the reason for it:
 *
 *  - **An override wins outright.** It is a TOTAL somebody typed — the partner
 *    on the submission form, or the run-completion auto-draft passing
 *    `runPayableAmount`'s already-multiplied figure. Multiplying it again is
 *    the #456 defect (850/unit → stored 7650 → shown 7650 x 9 = 68850).
 *    `unit_amount` is left null: there is no recorded rate behind a typed
 *    total, and dividing the total by the quantity would invent one.
 *  - **Otherwise the design's per-unit cost times the quantity.** With no
 *    quantity supplied this is `cost x 1`, which is byte-for-byte today's
 *    behaviour — this function cannot change an existing caller's amount.
 *
 * Rounded to two decimals: money, not float dust. Mirrors `runPayableAmount`.
 */
export const resolveDesignLineAmount = (input: {
  unit_cost: number
  quantity?: number | null
  override?: number | null
  unit_override?: number | null
}): { amount: number; quantity: number; unit_amount: number | null } => {
  const qty =
    Number.isFinite(Number(input.quantity)) && Number(input.quantity) > 0
      ? Number(input.quantity)
      : 1

  const override = Number(input.override)
  if (Number.isFinite(override) && override > 0) {
    return { amount: override, quantity: qty, unit_amount: null }
  }

  // A rate the caller knows better than the design does — the run-completion
  // auto-draft passing what the partner actually typed at completion, which
  // may differ from the design's stored estimate and is the agreed price.
  const unitOverride = Number(input.unit_override)
  if (Number.isFinite(unitOverride) && unitOverride > 0) {
    return {
      amount: Math.round(unitOverride * qty * 100) / 100,
      quantity: qty,
      unit_amount: unitOverride,
    }
  }

  const unit = Number(input.unit_cost)
  if (!Number.isFinite(unit) || unit <= 0) {
    return { amount: 0, quantity: qty, unit_amount: null }
  }

  return {
    amount: Math.round(unit * qty * 100) / 100,
    quantity: qty,
    unit_amount: unit,
  }
}

/**
 * PURE: what one payout line bills, given the RUNS it names as well as the
 * design behind it.
 *
 * 🔴 `resolveDesignLineAmount` alone was the #1616 defect. `payable-runs`
 * offered ₹810 for the Princess Highway run; creating the submission for that
 * exact run — naming it in `production_run_ids`, so there was no ambiguity —
 * wrote ₹1,056.40, the DESIGN's `estimated_cost`. +30%, and nothing surfaced
 * the difference: the create response returns `items: []`, so the amount was
 * invisible until the submission was fetched again. Two pricers over one run,
 * and the figure an operator reads was not the figure that got written.
 *
 * Precedence, and the reason for each step:
 *
 *  1. **A typed total wins outright.** Somebody typed it — the partner on the
 *     form, or the auto-draft passing `runPayableAmount`'s already-multiplied
 *     figure. Multiplying it again is #456.
 *  2. **A typed rate next**, for the same reason: a human who knows the agreed
 *     price outranks every stored estimate.
 *  3. **Then the RUNS**, via `runPayableOffer` — the same helper `payable-runs`
 *     offers from, so the screen and this path cannot disagree.
 *  4. **Then the design's per-unit cost**, which is where a hand-picked design
 *     line with no run behind it has always been priced.
 *
 * ⚠️ Step 4 still catches a claimed run carrying NO agreed rate. Refusing there
 * would block the documented flow of billing a run whose price was agreed
 * off-system; `payable-runs` flags such a run `payable: false` and shows the
 * design's figure as a suggestion, which is the same treatment.
 *
 * An explicit `quantity` combined with runs bills the RUNS' rate for that many
 * units: the caller is correcting how many, not what each one costs.
 */
/**
 * PURE: the units a request EXPLICITLY claims for one design, or null when it
 * states none.
 *
 * The run-claim guard runs before the lines are priced, so it cannot read the
 * resolved line — but it must agree with what that line will bill, or the
 * guard and the money would be answering different questions. Both read the
 * same two inputs, in the same precedence the pricer uses:
 *
 *   1. per-piece bands, whose folded quantity is the units they describe;
 *   2. an explicit per-design `quantities` entry.
 *
 * Null when neither is stated — and null means "the whole run" to the guard,
 * which is exactly what a caller who said nothing has always claimed.
 */
export const claimedQuantityForDesign = (
  designId: string,
  input: {
    quantities?: Record<string, number> | null
    rate_breakdown?: Record<string, RateSlice[]> | null
  }
): number | null => {
  const slices = input.rate_breakdown?.[designId]
  if (slices?.length) {
    const folded = foldRateBreakdown(slices)
    const banded = Number(folded.quantity)
    if (Number.isFinite(banded) && banded > 0) {
      return banded
    }
  }

  const stated = Number(input.quantities?.[designId])
  return Number.isFinite(stated) && stated > 0 ? stated : null
}

export const resolvePaymentLineAmount = (input: {
  runs?: Array<RunForPayout & { produced_quantity?: number | null }> | null
  unit_cost: number
  quantity?: number | null
  override?: number | null
  unit_override?: number | null
}): { amount: number; quantity: number; unit_amount: number | null } => {
  const runPrice = input.runs?.length ? resolveRunLinePrice(input.runs) : null

  const explicitQty =
    Number.isFinite(Number(input.quantity)) && Number(input.quantity) > 0
      ? Number(input.quantity)
      : null

  const override = Number(input.override)
  const unitOverride = Number(input.unit_override)
  const hasOverride = Number.isFinite(override) && override > 0
  const hasUnitOverride = Number.isFinite(unitOverride) && unitOverride > 0

  /**
   * The runs answer only when nobody typed a price. Their own quantity is used
   * unless the caller supplied one — and when the runs carry DIFFERENT rates
   * there is no single rate to record, so the total stands alone with a null
   * `unit_amount` rather than an invented average.
   */
  if (runPrice && !hasOverride && !hasUnitOverride) {
    if (runPrice.unit_amount == null) {
      /**
       * ⚠️ The supplied quantity is recorded but NOT multiplied — there is no
       * rate to multiply by. The runs' summed total stands, which is the only
       * figure that is actually agreed. Zeroing the line here because the
       * arithmetic is unavailable would put a 0 in front of a partner.
       */
      return {
        amount: runPrice.amount,
        quantity: explicitQty ?? runPrice.quantity,
        unit_amount: null,
      }
    }

    return resolveDesignLineAmount({
      unit_cost: runPrice.unit_amount,
      quantity: explicitQty ?? runPrice.quantity,
    })
  }

  return resolveDesignLineAmount({
    unit_cost: input.unit_cost,
    quantity: explicitQty ?? runPrice?.quantity,
    override: input.override,
    unit_override: input.unit_override,
  })
}

// Step 1a: Validate all designs for submission eligibility
const validateDesignsForSubmissionStep = createStep(
  "validate-designs-for-submission",
  async (
    input: {
      partner_id: string
      design_ids: string[]
      cost_overrides?: Record<string, number>
      /** Units billed per design. Absent means 1 — see `sanitizeQuantities`. */
      quantities?: Record<string, number>
      /** Per-unit rate per design, when the caller knows it better than the design does. */
      unit_amounts?: Record<string, number>
      require_design_status?: boolean
      /** Draft submissions also block a second Draft — see below. */
      status?: "Draft" | "Pending"
      /** design id → the completed run ids that line pays for. */
      production_run_ids?: Record<string, string[]>
      /** design id → its per-piece price bands (#1596). At least two. */
      rate_breakdown?: Record<string, RateSlice[]>
    },
    { container }
  ) => {
    if (!input.design_ids?.length) {
      return new StepResponse<ValidatedDesign[]>([])
    }

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    // 1. Fetch all designs
    const { data: designs } = await query.graph({
      entity: "designs",
      fields: ["id", "name", "status", "estimated_cost", "production_cost", "cost_breakdown"],
      filters: { id: input.design_ids },
    })

    const typedDesigns = designs as unknown as DesignGraphResult[]

    if (!typedDesigns || typedDesigns.length !== input.design_ids.length) {
      const found = new Set((typedDesigns || []).map((d) => d.id))
      const missing = input.design_ids.filter((id) => !found.has(id))
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Designs not found: ${missing.join(", ")}`
      )
    }

    // 2. Validate status — must be Commerce_Ready or Approved.
    // Skipped for the run-completion auto-draft, whose proof of finished work
    // is the completed run rather than the design's status.
    const ELIGIBLE_STATUSES = ["Commerce_Ready", "Approved"]
    /**
     * The statuses a verified completed run may stand in for.
     *
     * An ALLOWLIST, not a denylist, on purpose: a design status added later
     * lands OUTSIDE it and gets a loud 400 an admin can waive with
     * `require_design_status: false`, rather than silently becoming payable.
     *
     * `Conceptual` is deliberately absent. A design that never left the concept
     * stage cannot legitimately have a completed production run, so a claim
     * naming one is data drift, not a payout — and drift that pays out silently
     * is drift nobody ever fixes. There is exactly one such row on prod, against
     * 8 `Superseded`, which are ordinary and stay payable: a design revised
     * AFTER the partner finished producing it is still owed for. The admin
     * waiver remains for the case where the odd run turns out to be real.
     */
    const RUN_BACKED_ELIGIBLE_STATUSES = [
      "In_Development",
      "Technical_Review",
      "Sample_Production",
      "Revision",
      "Approved",
      "Rejected",
      "On_Hold",
      "Commerce_Ready",
      "Superseded",
    ]
    /**
     * A design whose line states the completed run it pays for is exempt.
     *
     * 🔴 Without this the partner runs screen (#1571 B half) could not submit
     * anything at all. `complete-production-run` sets the design to
     * Technical_Review, so the design a partner has just finished producing is
     * NEVER Approved/Commerce_Ready at the moment they bill for it — the gate
     * rejected precisely the claims it should wave through.
     *
     * This is the same reasoning the auto-draft already relies on, applied to
     * the partner's own claim: the proof of finished work is the COMPLETED RUN,
     * which is strictly stronger evidence than a status field. And it cannot be
     * forged — the run block below verifies every claimed run exists, is
     * `completed`, belongs to THIS partner, and is a run of THIS design,
     * throwing otherwise. A design named here without a run that survives those
     * checks never reaches the end of this step.
     *
     * ⚠️ Deliberately NOT the same as accepting `require_design_status: false`
     * from a partner. That would let a caller waive the gate on ANY design by
     * asking, which is why the partner validator refuses the field. This waives
     * it only where a verified run replaces it, per design; a design with no
     * claimed run is checked exactly as before.
     */
    const runBackedDesignIds = new Set(
      Object.entries(input.production_run_ids || {})
        .filter(([, runIds]) => (runIds || []).length > 0)
        .map(([designId]) => designId)
    )
    if (input.require_design_status !== false) {
      const ineligible = typedDesigns.filter(
        (d) =>
          !ELIGIBLE_STATUSES.includes(d.status) &&
          !(
            runBackedDesignIds.has(d.id) &&
            RUN_BACKED_ELIGIBLE_STATUSES.includes(d.status)
          )
      )
      if (ineligible.length) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Designs not eligible for payment (status must be Approved or Commerce_Ready): ${ineligible.map((d) => `${d.name || d.id} (${d.status})`).join(", ")}`
        )
      }
    }

    // 3. Validate all designs have a USABLE cost (estimated_cost,
    // production_cost, a partner-entered total override, or a caller-supplied
    // per-unit rate).
    //
    // 🔴 "Usable" means POSITIVE, not merely "not null". The guard used to ask
    // `=== null || === undefined`, so a stored **0** sailed through it — and
    // `resolveDesignLineAmount` then returns amount 0, creating a payment line
    // that bills nothing while looking like a real claim.
    //
    // That is not hypothetical. `POST /admin/designs/:id/recalculate-cost`
    // writes `total_estimated: 0` with `confidence: "estimated"` when the
    // estimator finds no BOM and no inventory history — it reports "I found
    // nothing" as "this costs nothing". Running it over nine designs on prod
    // turned four of them from null into 0, which is how this was found. A
    // design with no cost data must be REFUSED, exactly as it was before
    // somebody pressed recalculate.
    const overrides = input.cost_overrides || {}
    const suppliedUnitAmounts = input.unit_amounts || {}
    const isUsableCost = (value: unknown): boolean => {
      const n = Number(value)
      return Number.isFinite(n) && n > 0
    }
    const suppliedBreakdowns = input.rate_breakdown || {}
    const noCost = typedDesigns.filter(
      (d) =>
        !overrides[d.id] &&
        !suppliedUnitAmounts[d.id] &&
        /**
         * Per-piece bands ARE a stated cost (#1596) — the most explicit one
         * available. Omitting them here would refuse a mixed-price claim for a
         * design whose stored estimate is missing, which is precisely the case
         * the bands exist to express.
         */
        !suppliedBreakdowns[d.id]?.length &&
        /**
         * A design whose line names its finished runs is priced from THOSE
         * runs (#3095/#3098), so the design's own stored cost is not needed.
         * A producer's estimate-job design never carries one, and asking for it
         * stopped every estimate-job payout draft. The run price is still
         * checked: a line that comes out at 0 is refused below.
         */
        !runBackedDesignIds.has(d.id) &&
        !isUsableCost(d.estimated_cost) &&
        !isUsableCost((d as any).production_cost)
    )
    if (noCost.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Designs missing cost: ${noCost.map((d) => d.name || d.id).join(", ")}`
      )
    }

    // 4. Validate designs belong to the requesting partner
    const { data: linkResults } = await query.graph({
      entity: designPartnersLink.entryPoint,
      fields: ["design_id", "partner_id"],
      filters: {
        design_id: input.design_ids,
        partner_id: input.partner_id,
      },
    })

    const typedLinkResults = linkResults as unknown as DesignPartnerLinkResult[]
    const linkedDesignIds = new Set(
      (typedLinkResults || []).map((r) => r.design_id)
    )
    const notOwned = input.design_ids.filter((id) => !linkedDesignIds.has(id))
    if (notOwned.length) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Designs not assigned to this partner: ${notOwned.join(", ")}`
      )
    }

    // 5. Check no design is already in a Pending or Under_Review submission
    const { data: existingLinks } = await query.graph({
      entity: submissionDesignsLink.entryPoint,
      fields: ["design_id", "payment_submission.*"],
      filters: { design_id: input.design_ids },
    })

    // A Draft counts as blocking when we're about to create ANOTHER Draft:
    // the run-completion auto-draft fires per completion, and without this a
    // design completed twice (a redo, a re-dispatch) would accumulate duplicate
    // drafts. A partner submitting by hand is NOT blocked by their own draft —
    // that's them turning the draft into a real submission.
    const typedExistingLinks = existingLinks as unknown as SubmissionDesignLinkResult[]
    const blockingStatuses = new Set(["Pending", "Under_Review"])
    if (input.status === "Draft") {
      blockingStatuses.add("Draft")
    }
    const activeSubmissionDesigns = (typedExistingLinks || []).filter((link) => {
      const status = link.payment_submission?.status
      return !!status && blockingStatuses.has(status)
    })

    if (activeSubmissionDesigns.length) {
      /**
       * #1596 — a design in an open submission no longer blocks OUTRIGHT.
       * A run is claimed by quantity now, so billing 4 of a run ordered for 9
       * and coming back for the rest is the whole point, and this design-level
       * check refused it on the strength of the design alone.
       *
       * `designsBlockedByOpenClaims` stands the guard down in exactly one
       * situation — both this claim and every open prior NAME their runs, which
       * is when `assessRunClaims` in step 6 has the arithmetic to answer
       * properly. Everything else, opaque priors included, still refuses.
       */
      const openByDesign = new Map<string, string[]>()
      for (const link of activeSubmissionDesigns) {
        const designId = String(link.design_id)
        // `payment_submission.*` fetches the id; the link result type only
        // declares `status`, so it is read off the runtime shape.
        const submissionId = String(
          (link.payment_submission as any)?.id || ""
        )
        // No "exclude self" here: create has no submission of its own yet.
        if (!submissionId) {
          continue
        }
        openByDesign.set(designId, [
          ...new Set([...(openByDesign.get(designId) || []), submissionId]),
        ])
      }

      const submissionService: PaymentSubmissionsService = container.resolve(
        PAYMENT_SUBMISSIONS_MODULE
      )
      const openPriorItems = (await submissionService.listPaymentSubmissionItems(
        { design_id: input.design_ids },
        { relations: ["submission"] }
      )) as any[]

      const blocked = designsBlockedByOpenClaims({
        design_ids: input.design_ids,
        claimed_runs: input.production_run_ids,
        open_submissions_by_design: openByDesign,
        prior_lines: (openPriorItems || []).map((item) => ({
          design_id: item.design_id ? String(item.design_id) : null,
          submission_id: String(item.submission?.id ?? item.submission_id ?? ""),
          submission_status: item.submission?.status ?? null,
          production_run_ids: (item.production_run_ids || []) as string[],
        })),
      })

      if (blocked.length) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          designOpenClaimsMessage(blocked)
        )
      }
    }

    /**
     * 6. The runs a line claims to be paying for must actually be that
     *    partner's, that design's, finished — and not already paid for.
     *
     * 🔴 This is the guard the design-level check in step 5 cannot be. That
     * one asks "is this design in an OPEN submission", which stops being true
     * the moment the submission is Approved or Paid. A design is produced many
     * times, so once the first payout closes, the very same completed run can
     * be submitted again and the second claim looks identical to the first.
     * Nothing in the record could tell them apart, because nothing recorded
     * which run was paid for.
     *
     * Scoped to items of the SAME designs rather than every item ever written:
     * a run belongs to exactly one design, so a prior billing of it can only
     * live on a line for that design. Exact, and bounded by the request.
     */
    const claimedRuns = input.production_run_ids || {}
    const allClaimedRunIds = [
      ...new Set(Object.values(claimedRuns).flat().filter(Boolean)),
    ]

    /**
     * The claimed runs, kept in scope so the LINE CAN BE PRICED FROM THEM
     * below (#1616). Empty when nothing was claimed.
     */
    const runById = new Map<string, any>()

    if (allClaimedRunIds.length) {
      const { data: runs } = await query.graph({
        entity: "production_runs",
        fields: [
          "id",
          "design_id",
          "partner_id",
          "status",
          /**
           * ⚠️ The money fields are FETCHED, not merely typed. `runPayableOffer`
           * reads all four, and a pricer reading a field the query never asked
           * for silently prices everything at zero.
           */
          "quantity",
          "produced_quantity",
          /**
           * #1596 short-close — `runBillableCeiling` reads it. Without it here
           * the ceiling silently stays the ORDERED quantity and every short
           * close is ignored on this path.
           */
          "short_closed_at",
          // #3095 — the ceiling closes once made + rejected reaches the order.
          "rejected_quantity",
          "arrived_quantity",
          "handed_over_quantity",
          "metadata",
          "partner_cost_estimate",
          "cost_type",
        ],
        filters: { id: allClaimedRunIds },
      })
      const typedRuns = (runs || []) as unknown as ProductionRunGraphResult[]
      for (const run of typedRuns) {
        runById.set(run.id, run)
      }

      const missing = allClaimedRunIds.filter((id) => !runById.has(id))
      if (missing.length) {
        throw new MedusaError(
          MedusaError.Types.NOT_FOUND,
          `Production runs not found: ${missing.join(", ")}`
        )
      }

      for (const [designId, runIds] of Object.entries(claimedRuns)) {
        if (!input.design_ids.includes(designId)) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `production_run_ids names design ${designId}, which is not in design_ids`
          )
        }
        for (const runId of runIds) {
          const run = runById.get(runId)!
          if (String(run.design_id || "") !== designId) {
            throw new MedusaError(
              MedusaError.Types.INVALID_DATA,
              `Production run ${runId} is not a run of design ${designId}`
            )
          }
          if (String(run.partner_id || "") !== input.partner_id) {
            throw new MedusaError(
              MedusaError.Types.NOT_ALLOWED,
              `Production run ${runId} does not belong to this partner`
            )
          }
          if (String(run.status || "") !== "completed") {
            throw new MedusaError(
              MedusaError.Types.INVALID_DATA,
              `Production run ${runId} is not completed (${run.status})`
            )
          }
        }
      }

      /**
       * Already paid for? A Rejected submission never paid anyone, so its
       * lines release their runs; everything else — Draft, Pending,
       * Under_Review, Approved, Paid — is a live claim on that run.
       *
       * 🔴 Scoped by PARTNER, not by design. This used to fetch priors with
       * `{ design_id: input.design_ids }`, on the reasoning that a run belongs
       * to one design so a prior billing of it could only sit on a line for
       * that design. A line sourced from anything other than a design carries
       * `design_id: null`, so that query could not see it, and the same run
       * could be billed once from each side with neither claim visible to the
       * other. See `lib/run-claims`.
       */
      const submissionService: PaymentSubmissionsService = container.resolve(
        PAYMENT_SUBMISSIONS_MODULE
      )
      /**
       * #1596 — a run is claimed by QUANTITY, not as a boolean.
       *
       * A partner who finishes 1 of 10, bills it, and bills the other 9 later
       * at a different rate was refused outright by the old whole-run claim,
       * which is what made reject-and-replace the only way to correct a claim.
       * Now: the units already claimed are summed and diffed against what the
       * run was ordered for.
       *
       * ⚠️ Only an EXPLICIT quantity — stated per design, or implied by the
       * per-piece bands — makes this claim partial. Saying nothing still claims
       * the whole run, so nothing previously refused becomes allowed by
       * accident.
       */
      const tallies = await listPartnerRunTallies(
        submissionService as any,
        input.partner_id
      )
      const requested = requestedRunQuantities(
        Object.entries(claimedRuns).map(([designId, runIds]) => ({
          production_run_ids: runIds,
          quantity: claimedQuantityForDesign(designId, input),
        }))
      )
      const overclaimed = assessRunClaims({
        requestedByRun: requested,
        runs: runById,
        tallies,
      })
      if (overclaimed.length) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          runsOverclaimedMessage(overclaimed)
        )
      }
    }

    /**
     * 7. The same question for a claim that names NO runs (#1556).
     *
     * 🔴 Step 6 is exact, and it is gated on `allClaimedRunIds.length` — it
     * only runs when the new submission names runs. A submission that names
     * none skips it entirely, and step 5 has already stopped being true once
     * the first payout is Approved or Paid. So a design could be billed, paid,
     * and billed again with no run ids, and NOTHING would object. The two
     * claims are indistinguishable afterwards because the second recorded no
     * evidence of what it was for.
     *
     * There is no arithmetic that rescues this: a claim naming nothing cannot
     * be diffed against what was already paid. The model already takes the
     * honest position — a line whose provenance is not `recorded` reads as
     * UNKNOWN, never as clear — and paying twice is far harder to undo than a
     * refusal a partner can act on in one step. The create screen has sent
     * `production_run_ids` since #1579, so "name the runs" is a field away.
     */
    if (input.design_ids?.length) {
      const submissionService: PaymentSubmissionsService = container.resolve(
        PAYMENT_SUBMISSIONS_MODULE
      )
      const priorItems = (await submissionService.listPaymentSubmissionItems(
        { design_id: input.design_ids },
        { relations: ["submission"] }
      )) as any[]

      const conflicts = designsBilledWithoutRunEvidence({
        design_ids: input.design_ids,
        claimed_runs: input.production_run_ids,
        prior_lines: (priorItems || []).map((item) => ({
          design_id: item.design_id ? String(item.design_id) : null,
          submission_status: item.submission?.status ?? null,
          submission_id: item.submission?.id ?? item.submission_id ?? null,
          run_provenance: item.run_provenance ?? null,
        })),
      })

      if (conflicts.length) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          runlessResubmitMessage(conflicts)
        )
      }
    }

    const quantities = input.quantities || {}
    const unitAmounts = input.unit_amounts || {}
    const breakdowns = input.rate_breakdown || {}

    const validated: ValidatedDesign[] = typedDesigns.map((d) => {
      /**
       * Per-piece prices win outright (#1596). Somebody stated, band by band,
       * what each piece costs — that outranks every stored estimate and every
       * single-rate override, and it is the only statement that can describe a
       * mixed-price line at all.
       *
       * 🔴 `unit_amount` comes from the fold, which returns null the moment two
       * bands disagree. It is never an average: the model says a reader wanting
       * "9 × 850" must read `unit_amount` rather than dividing, so a rate
       * nobody agreed to would be read as one they did.
       */
      const slices = breakdowns[d.id]
      if (slices?.length) {
        const folded = foldRateBreakdown(slices)
        // Two spellings of one total must agree, or the caller decides which.
        assertBreakdownMatchesTotal(d.id, folded, overrides[d.id])

        return {
          id: d.id,
          name: d.name,
          estimated_cost: folded.amount,
          quantity: folded.quantity,
          unit_amount: folded.unit_amount,
          cost_breakdown: d.cost_breakdown,
          production_run_ids: claimedRuns[d.id]?.length
            ? [...new Set(claimedRuns[d.id])]
            : null,
          rate_breakdown: slices,
        }
      }

      const line = resolvePaymentLineAmount({
        runs: (claimedRuns[d.id] || [])
          .map((runId) => runById.get(runId))
          .filter(Boolean),
        // `estimated_cost` / `production_cost` are PER FINISHED UNIT. Treating
        // either as a line total is the #1554 defect (#1554).
        unit_cost: Number(d.estimated_cost || (d as any).production_cost || 0),
        quantity: quantities[d.id],
        override: overrides[d.id],
        unit_override: unitAmounts[d.id],
      })
      if (!(Number(line.amount) > 0)) {
        // Same refusal as the missing-cost check above: a line that bills 0
        // only looks like a claim. Reached when the named runs carry no price.
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Designs missing cost: ${d.name || d.id}`
        )
      }

      return {
        id: d.id,
        name: d.name,
        estimated_cost: line.amount,
        quantity: line.quantity,
        unit_amount: line.unit_amount,
        cost_breakdown: d.cost_breakdown,
        production_run_ids: claimedRuns[d.id]?.length
          ? [...new Set(claimedRuns[d.id])]
          : null,
        rate_breakdown: null,
      }
    })

    return new StepResponse(validated)
  }
)

// Step 1b: Validate all tasks for submission eligibility
const validateTasksForSubmissionStep = createStep(
  "validate-tasks-for-submission",
  async (
    input: {
      partner_id: string
      task_ids: string[]
      cost_overrides?: Record<string, number>
    },
    { container }
  ) => {
    if (!input.task_ids?.length) {
      return new StepResponse<ValidatedTask[]>([])
    }

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    // 1. Fetch all tasks
    const { data: tasks } = await query.graph({
      entity: "task",
      fields: [
        "id",
        "title",
        "status",
        "estimated_cost",
        "actual_cost",
        "cost_currency",
        "cost_type",
      ],
      filters: { id: input.task_ids },
    })

    const typedTasks = tasks as unknown as TaskGraphResult[]

    if (!typedTasks || typedTasks.length !== input.task_ids.length) {
      const found = new Set((typedTasks || []).map((t) => t.id))
      const missing = input.task_ids.filter((id) => !found.has(id))
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Tasks not found: ${missing.join(", ")}`
      )
    }

    /*
     * 2. Only a finished task can be billed.
     *
     * The rule itself lives in `lib/task-payable.ts`, shared with
     * `GET /partners/payment-submissions/payable-tasks`. It used to be a local
     * `const ELIGIBLE_STATUSES = ["completed"]` here and a second copy in the
     * partner UI's create screen. They agreed — but nothing MADE them agree,
     * and a client on a stale bundle offering a task this step then refuses
     * surfaces as a failed submission at the end of a filled-in form.
     *
     * 🔴 This check stays regardless of what the read route says. A list can be
     * stale by the time a form is submitted; this is the moment the money is
     * decided.
     */
    // The partner's typed price counts as the task's cost (see TaskPayableOptions).
    const overrides = input.cost_overrides || {}
    const verdictOf = (t: (typeof typedTasks)[number]) =>
      taskPayableVerdict(t, { costOverride: overrides[t.id] })
    const ineligible = typedTasks.filter((t) => !verdictOf(t).payable)
    if (ineligible.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Tasks not eligible for payment: ${ineligible
          .map((t) => `${t.title || t.id} (${verdictOf(t).reason ?? t.status})`)
          .join(", ")}`
      )
    }

    // 3. Every task must have a cost (prefer actual_cost, fall back to
    // estimated_cost, or a partner-entered override)
    const noCost = typedTasks.filter(
      (t) =>
        !overrides[t.id] &&
        (t.actual_cost === null || t.actual_cost === undefined) &&
        (t.estimated_cost === null || t.estimated_cost === undefined)
    )
    if (noCost.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Tasks missing cost: ${noCost.map((t) => t.title || t.id).join(", ")}`
      )
    }

    // 4. Tasks must belong to the requesting partner
    const { data: partnerTasks } = await query.graph({
      entity: partnerTaskLink.entryPoint,
      fields: ["partner_id", "task_id"],
      filters: {
        partner_id: input.partner_id,
        task_id: input.task_ids,
      },
    })
    const typedPartnerTasks = partnerTasks as unknown as PartnerTaskLinkResult[]
    const linkedTaskIds = new Set(
      (typedPartnerTasks || []).map((r) => r.task_id)
    )
    const notOwned = input.task_ids.filter((id) => !linkedTaskIds.has(id))
    if (notOwned.length) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Tasks not assigned to this partner: ${notOwned.join(", ")}`
      )
    }

    // 5. No task can already be in an active submission
    const { data: existingLinks } = await query.graph({
      entity: submissionTasksLink.entryPoint,
      fields: ["task_id", "payment_submission.*"],
      filters: { task_id: input.task_ids },
    })

    const typedExistingLinks = existingLinks as unknown as SubmissionTaskLinkResult[]
    const activeSubmissionTasks = (typedExistingLinks || []).filter((link) => {
      const status = link.payment_submission?.status
      return status === "Pending" || status === "Under_Review"
    })
    if (activeSubmissionTasks.length) {
      const ids = [
        ...new Set(activeSubmissionTasks.map((l) => l.task_id)),
      ]
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Tasks already in an active payment submission: ${ids.join(", ")}`
      )
    }

    const validated: ValidatedTask[] = typedTasks.map((t) => ({
      id: t.id,
      title: t.title,
      amount: overrides[t.id] ?? Number(t.actual_cost ?? t.estimated_cost ?? 0),
      cost_breakdown: {
        cost_currency: t.cost_currency,
        cost_type: t.cost_type,
        estimated_cost: t.estimated_cost,
        actual_cost: t.actual_cost,
        ...(overrides[t.id] != null ? { override_amount: overrides[t.id] } : {}),
      },
    }))

    return new StepResponse(validated)
  }
)

// Step 2: Create the submission record with items (designs and/or tasks)
export type ValidatedRunLine = {
  run_ids: string[]
  label: string
  amount: number
  quantity: number
  unit_amount: number | null
  order_id: string | null
  cost_breakdown: Record<string, unknown>
}

export type ValidatedDropshipLine = {
  order_id: string
  label: string
  amount: number
  quantity: number
  cost_breakdown: Record<string, unknown>
}

export type ValidatedStoreSaleLine = {
  order_id: string
  label: string
  amount: number
  quantity: number
  cost_breakdown: Record<string, unknown>
}

export type ValidatedInventoryLine = {
  inventory_order_id: string
  inventory_order_name: string
  amount: number
  quantity: number
  cost_breakdown: Record<string, unknown>
}

/**
 * Run-sourced lines: the runs must be this partner's, completed, and not
 * already claimed.
 *
 * The ownership checks mirror the design path's step 6 exactly, minus the
 * "belongs to this design" check, which is meaningless here — these runs have
 * no design. What replaces it is the `order_id` cross-check below: if a caller
 * names a commissioning order, every run on the line must actually belong to
 * it, or the line's provenance is decoration.
 */
/**
 * PURE: the currency a run line's amount is stated in. The caller's word
 * first; else the runs' `cost_currency` (they must agree — one line cannot
 * add AUD and INR runs together); else the submission's own currency.
 * Exported for the unit test.
 */
export function runLineCurrency(
  stated: string | null | undefined,
  runs: Array<{ id?: string; cost_currency?: string | null }>,
  target: string
): string {
  const explicit = normaliseCurrency(stated)
  if (explicit) return explicit
  const costed = [...new Set(runs.map((r) => normaliseCurrency(r.cost_currency)).filter(Boolean))]
  if (costed.length > 1) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Runs ${runs.map((r) => r.id).join(", ")} are costed in different currencies (${costed.join(", ").toUpperCase()}). Put them on separate lines.`
    )
  }
  return costed[0] || normaliseCurrency(target) || "inr"
}

const validateRunLinesStep = createStep(
  "validate-run-lines-for-submission",
  async (
    input: {
      partner_id: string
      run_lines: NonNullable<CreatePaymentSubmissionInput["run_lines"]>
      /** The submission's currency — every line is converted into it. */
      currency?: string
    },
    { container }
  ) => {
    const lines = input.run_lines || []
    if (!lines.length) return new StepResponse<ValidatedRunLine[]>([])

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

    const allRunIds = [
      ...new Set(lines.flatMap((line) => line.run_ids || []).filter(Boolean)),
    ]
    if (!allRunIds.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "A run-sourced line must name at least one production run."
      )
    }

    const { data: runs } = await query.graph({
      entity: "production_runs",
      fields: [
        "id",
        "partner_id",
        "status",
        "quantity",
        "produced_quantity",
        // #1596 short-close — read by `runBillableCeiling` inside
        // `assessRunClaims` below. Omit it and every close is ignored here.
        "short_closed_at",
        "rejected_quantity",
        "arrived_quantity",
        "handed_over_quantity",
        "metadata",
        "partner_cost_estimate",
        "cost_type",
        "cost_currency",
        "order_id",
      ],
      filters: { id: allRunIds },
    })
    const runById = new Map(
      ((runs || []) as any[]).map((run) => [String(run.id), run])
    )

    const missing = allRunIds.filter((id) => !runById.has(id))
    if (missing.length) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Production runs not found: ${missing.join(", ")}`
      )
    }

    for (const runId of allRunIds) {
      const run = runById.get(runId)!
      if (String(run.partner_id || "") !== input.partner_id) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Production run ${runId} does not belong to this partner`
        )
      }
      if (String(run.status || "") !== "completed") {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Production run ${runId} is not completed (${run.status})`
        )
      }
    }

    /**
     * 🔴 The double-pay guard, partner-scoped. A run-sourced line and a
     * design-sourced line can name the same run, and only a partner-scoped
     * lookup sees both — see `lib/run-claims`.
     */
    const submissionService: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )
    const tallies = await listPartnerRunTallies(
      submissionService as any,
      input.partner_id
    )
    // #1596 — quantity-aware, same rule as the design path: a line naming one
    // run for N units claims N of it, anything else claims the run whole.
    const overclaimed = assessRunClaims({
      requestedByRun: requestedRunQuantities(
        lines.map((line) => ({
          production_run_ids: line.run_ids,
          quantity: (line as any).quantity,
        }))
      ),
      runs: runById,
      tallies,
    })
    if (overclaimed.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        runsOverclaimedMessage(overclaimed)
      )
    }

    // A run may be claimed only once ACROSS the lines of this submission too —
    // two lines naming the same run would each pass the prior-claim check above
    // and bill it twice in a single request.
    const seen = new Set<string>()
    for (const line of lines) {
      for (const runId of line.run_ids || []) {
        if (seen.has(runId)) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Production run ${runId} is claimed by more than one line of this submission`
          )
        }
        seen.add(runId)
      }
    }

    const target = normaliseCurrency(input.currency) || "inr"
    const validated: ValidatedRunLine[] = []
    for (const line of lines) {
      const lineRuns = (line.run_ids || []).map((id) => runById.get(id)!)

      if (line.order_id) {
        const foreign = lineRuns.filter(
          (run) => String(run.order_id || "") !== String(line.order_id)
        )
        if (foreign.length) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Runs ${foreign.map((r) => r.id).join(", ")} do not belong to order ${line.order_id}`
          )
        }
      }

      let resolved
      try {
        resolved = resolveRunLineAmount({
          runs: lineRuns,
          amount: line.amount,
          quantity: line.quantity,
          // #3095 — the payable screen's figure: made, capped at ordered.
          deriveAmount: (run) => runPayableOffer(run as any).amount,
        })
      } catch (e: any) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
      }

      /*
       * #3097 — the line's own currency: what the caller stated, else the
       * runs' `cost_currency`. A run costed in AUD on an INR payout was added
       * to the rupee total as rupees. It is converted at a rate that is
       * recorded on the line; with no rate the line is refused, never added
       * unconverted (see lib/submission-currency).
       */
      const source = runLineCurrency(line.currency, lineRuns, target)
      let amount = resolved.amount
      let unitAmount = resolved.unit_amount
      let costBreakdown: Record<string, unknown> = resolved.cost_breakdown
      if (source !== target) {
        let rate: number | null = null
        try {
          rate = await fetchExchangeRate(source, target)
        } catch {
          rate = null
        }
        let converted
        try {
          converted = convertAmount({ amount, from: source, to: target, rate })
        } catch (e: any) {
          throw new MedusaError(
            MedusaError.Types.INVALID_DATA,
            `Runs ${line.run_ids.join(", ")} are costed in ${source.toUpperCase()} and this payout is in ${target.toUpperCase()}, and no exchange rate could be found. ` +
              `State the amount in ${target.toUpperCase()}, or try again when the rate is available.`
          )
        }
        amount = converted.amount
        unitAmount = unitAmount == null ? null : Math.round(unitAmount * converted.conversion!.rate * 100) / 100
        costBreakdown = withConversion(costBreakdown, converted.conversion) ?? costBreakdown
      }

      validated.push({
        run_ids: line.run_ids,
        label:
          line.label ||
          (line.order_id
            ? `Production for order ${line.order_id}`
            : `Production runs (${line.run_ids.length})`),
        amount,
        quantity: resolved.quantity,
        unit_amount: unitAmount,
        order_id: line.order_id ?? null,
        cost_breakdown: costBreakdown,
      })
    }

    return new StepResponse(validated)
  }
)

/**
 * Inventory-order lines: the order must be this partner's, have receipts, and
 * not already be claimed.
 *
 * ⚠️ The amount is derived from the TYPED `line_fulfillments` rows, never from
 * `total_price` (what was ordered) and never from
 * `metadata.partner_delivery_history` (which disagrees with the typed rows —
 * #1613). See `lib/inventory-order-value`.
 */
const validateInventoryOrderLinesStep = createStep(
  "validate-inventory-order-lines-for-submission",
  async (
    input: {
      partner_id: string
      inventory_order_lines: NonNullable<
        CreatePaymentSubmissionInput["inventory_order_lines"]
      >
    },
    { container }
  ) => {
    const lines = input.inventory_order_lines || []
    if (!lines.length) return new StepResponse<ValidatedInventoryLine[]>([])

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const orderIds = [
      ...new Set(lines.map((l) => l.inventory_order_id).filter(Boolean)),
    ]

    if (orderIds.length !== lines.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "An inventory order may appear only once per submission — an order is claimed whole."
      )
    }

    const { data: orders } = await query.graph({
      entity: "inventory_orders",
      fields: [
        "id",
        "status",
        "total_price",
        "currency_code",
        // 🔴 When the order may be billed (#2315). `assessInventoryOrderClaims`
        // reads these; unfetched they read as pay-on-receipt and refuse.
        "payment_terms",
        "advance_percent",
        "is_sample",
        // 🔴 #2732 S1c — a producer's purchase is billable only after our
        // quality check. Unfetched, it would read as our own order: ungated.
        "buyer_partner_id",
        "quality_checks.result",
        "quality_checks.outcome",
        "quality_checks.credit_amount",
        "quality_checks.created_at",
        "partner.id",
        "orderlines.id",
        "orderlines.quantity",
        "orderlines.price",
        // Per-unit colour/finishing charge — part of what is owed. Must match
        // the field list in `payable-inventory-orders.ts`, or the offer and the
        // bill price the same order differently.
        "orderlines.extra_cost",
        "orderlines.material_name",
        "orderlines.line_fulfillments.quantity_delta",
        /**
         * 🔴 The amounts that are not goods (#1737). `assessInventoryOrderClaims`
         * reads these to build the ceiling; without them here the guard sees
         * `undefined`, silently falls back to bare `total_price`, and refuses a
         * legitimate claim for the tax the partner is owed. A guard reading a
         * field the query never fetched is dead code that types perfectly.
         */
        "charges.type",
        "charges.amount",
      ],
      filters: { id: orderIds },
    })
    const orderById = new Map(
      ((orders || []) as any[]).map((order) => [String(order.id), order])
    )

    const missing = orderIds.filter((id) => !orderById.has(id))
    if (missing.length) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Inventory orders not found: ${missing.join(", ")}`
      )
    }

    const submissionService: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )
    const { inventoryOrders: claimed } = await listPartnerClaims(
      submissionService as any,
      input.partner_id
    )
    const validated: ValidatedInventoryLine[] = lines.map((line) => {
      const order = orderById.get(line.inventory_order_id)!

      /**
       * 🔴 The order must be OWNED by the partner being paid — and an order
       * with no owner at all is refused, not waved through (#1710).
       *
       * This guard used to read `if (ownerId && ownerId !== partner_id)`, so a
       * dangling link — an inventory order with no `partner` row, which is 8 of
       * 16 orders in a dev database — satisfied it by having nothing to
       * compare. That was survivable while only an admin naming an explicit
       * `partner_id` could reach this step. It stopped being survivable when
       * the partner portal gained `inventory_order_lines` (#1710): a partner
       * could then bill for any unowned order in the system, and the callee is
       * the one that has to refuse.
       *
       * ⚠️ Same shape as the dangling publishable key that made a tenant filter
       * evaluate to "no filter" and rendered every storefront's data to
       * everyone. A missing id is not permission; it is a missing answer.
       */
      const ownerId = order.partner?.id ?? order.partner?.[0]?.id ?? null
      if (!ownerId) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Inventory order ${line.inventory_order_id} is not linked to any partner, ` +
            `so it cannot be billed as this partner's goods. Link the order to its ` +
            `supplier first.`
        )
      }
      if (String(ownerId) !== input.partner_id) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Inventory order ${line.inventory_order_id} does not belong to this partner`
        )
      }

      const value = valueInventoryOrderByReceipts(order.orderlines || [])

      /**
       * An amountless line bills exactly what the payable list offers — the
       * receipts not yet claimed, or the advance before any (#2315, #1712).
       * With nothing left to offer it falls back to the receipts figure, so the
       * guard below refuses it with the real reason.
       */
      const { amount: offered, limit: terms } = orderBillableOffer(
        order,
        value,
        claimed.get(line.inventory_order_id)?.claimed_total ?? 0
      )
      const isAdvance = terms.basis === "advance"

      const amount =
        line.amount != null && Number.isFinite(Number(line.amount))
          ? Math.round(Number(line.amount) * 100) / 100
          : isAdvance || offered > 0
            ? offered
            : value.total

      const paidAheadNote = line.paid_ahead_note?.trim() || null
      if (paidAheadNote && line.amount == null) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Inventory order ${line.inventory_order_id}: a paid-ahead line must state the ` +
            `amount that was paid — it is never derived.`
        )
      }

      if (!(amount > 0)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Inventory order ${line.inventory_order_id} has no recorded receipts to bill ` +
            `(status ${order.status}). Nothing has been delivered against it, so a payout ` +
            `would be for nothing — record the delivery first, or, if the supplier is ` +
            `paid in advance, set the order's payment terms to advance.`
        )
      }

      return {
        inventory_order_id: line.inventory_order_id,
        inventory_order_name: `Inventory order ${line.inventory_order_id}`,
        amount,
        quantity: value.received_quantity || 1,
        cost_breakdown: {
          source: "inventory_order",
          basis:
            line.amount != null
              ? "explicit_total"
              : isAdvance
                ? "advance"
                : "received_x_unit_price",
          /**
           * 🔑 Paid before delivery, under the order's advance terms (#2315).
           * Stated on the line so a reviewer and the partner can see it —
           * whatever `basis` says about how the figure was chosen.
           */
          is_advance: isAdvance,
          advance_percent: terms.advance_percent,
          /** #2817 — paid ahead of the terms, with the admin's stated reason. */
          ...(paidAheadNote ? { paid_ahead: true, paid_ahead_note: paidAheadNote } : {}),
          ordered_total: Number(order.total_price ?? 0),
          received_quantity: value.received_quantity,
          lines: value.lines,
          breakdown: describeInventoryOrderValue(value),
        },
      }
    })

    /**
     * The double-pay guard, as a HEADROOM check rather than a flag (#1617).
     *
     * An inventory order used to be claimed whole: it appeared on a live
     * submission, so a second line naming it was refused outright. That was
     * right about the hole it closed, but it assumed one order => one payout.
     * Real payouts arrive in TRANCHES — ₹30,000 of an agreed ₹35,000 was
     * released on `inv_order_01K76V5J4KKS3EC71D2R2MNJSP`, and recording that
     * honestly made the remaining ₹5,000 unbillable through this route. The
     * only ways out were to overstate the payout or to reject a payment that
     * really happened.
     *
     * So compare a SUM against what the order may have billed: the value of
     * the goods that arrived (#1712), never above the ordered total.
     */
    const requestedByOrder = new Map<string, number>()
    for (const line of validated) {
      // Summed per order across THIS submission too: two lines naming one order
      // must be weighed together, or the guard is defeated by splitting a line.
      requestedByOrder.set(
        line.inventory_order_id,
        (requestedByOrder.get(line.inventory_order_id) ?? 0) + line.amount
      )
    }

    const paidAhead = new Set(
      lines
        .filter((l) => !!l.paid_ahead_note?.trim())
        .map((l) => l.inventory_order_id)
    )
    const overclaimed = assessInventoryOrderClaims({
      requestedByOrder,
      orders: orderById,
      claims: claimed,
      paidAhead,
    })

    if (overclaimed.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        inventoryOrdersAlreadyClaimedMessage(overclaimed, claimed)
      )
    }

    return new StepResponse(validated)
  }
)

/**
 * #2732 — drop-ship lines: the order must be one this partner shipped
 * (`listPayableDropshipShipments` reads ownership from the drop-ship point),
 * and the line may not take the order past its locked amount.
 */
const validateDropshipLinesStep = createStep(
  "validate-dropship-lines-for-submission",
  async (
    input: {
      partner_id: string
      dropship_lines: NonNullable<CreatePaymentSubmissionInput["dropship_lines"]>
    },
    { container }
  ) => {
    const lines = input.dropship_lines || []
    if (!lines.length) return new StepResponse<ValidatedDropshipLine[]>([])

    const ids = lines.map((l) => l.order_id)
    if (new Set(ids).size !== ids.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "A drop-ship order may appear only once per payout."
      )
    }

    const payable = await listPayableDropshipShipments(container, input.partner_id, {
      includePaid: true,
    })
    const byOrder = new Map(payable.map((p) => [p.order_id, p]))

    const validated = lines.map((line) => {
      const row = byOrder.get(line.order_id)
      if (!row) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Order ${line.order_id} is not a drop-ship order this partner has shipped. ` +
            `A supplier is owed only once the courier has the parcel.`
        )
      }
      const amount =
        line.amount != null && Number.isFinite(Number(line.amount))
          ? Math.round(Number(line.amount) * 100) / 100
          : row.payable
      if (row.collected_by === "seller") {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Drop-ship order #${row.display_id ?? line.order_id} was paid into the seller's own ` +
            `payment account, so JYT never held the money. The seller pays the maker for it.`
        )
      }
      if (!(amount > 0)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Drop-ship order #${row.display_id ?? line.order_id} is already paid ` +
            `(₹${row.claimed} of ₹${row.amount} on payouts` +
            `${row.paid_outside ? `, ₹${row.paid_outside} paid outside JYT` : ""}).`
        )
      }
      if (amount > row.payable + 0.005) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Drop-ship order #${row.display_id ?? line.order_id}: ₹${amount} is more than the ` +
            `₹${row.payable} still owed (₹${row.amount} for the order, ₹${row.claimed} already on payouts` +
            `${row.paid_outside ? `, ₹${row.paid_outside} paid outside JYT` : ""}).`
        )
      }
      return {
        order_id: line.order_id,
        label: `Drop-ship order #${row.display_id ?? line.order_id}`,
        amount,
        quantity: row.lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0) || 1,
        cost_breakdown: {
          source: "dropship",
          basis: line.amount != null ? "explicit_total" : "payable_remaining",
          order_amount: row.amount,
          claimed_before: row.claimed,
          locked: row.locked,
          awb: row.awb,
          shipped_at: row.shipped_at,
          lines: row.lines,
        },
      }
    })

    return new StepResponse(validated)
  }
)

/**
 * Store-sale lines: the order must be a sale on this partner's own store that
 * JYT collected, fully delivered and past the return window, and the line may
 * not take the order past what it owes the seller.
 */
const validateStoreSaleLinesStep = createStep(
  "validate-store-sale-lines-for-submission",
  async (
    input: {
      partner_id: string
      store_sale_lines: NonNullable<CreatePaymentSubmissionInput["store_sale_lines"]>
    },
    { container }
  ) => {
    const lines = input.store_sale_lines || []
    if (!lines.length) return new StepResponse<ValidatedStoreSaleLine[]>([])

    const ids = lines.map((l) => l.order_id)
    if (new Set(ids).size !== ids.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "A store sale may appear only once per payout.")
    }

    const rows = await listStoreSaleSettlements(container, input.partner_id, {
      includePending: true,
      includePaid: true,
    })
    const byOrder = new Map(rows.map((r) => [r.order_id, r]))

    const validated = lines.map((line) => {
      const row = byOrder.get(line.order_id)
      if (!row) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `Order ${line.order_id} is not a sale on this partner's own store.`
        )
      }
      const name = `Store sale #${row.display_id ?? line.order_id}`
      if (row.status === "seller_collected") {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `${name} was paid into the seller's own payment account, so JYT never held the money.`
        )
      }
      if (row.status === "awaiting_delivery") {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `${name} is not delivered yet. A store sale is paid 7 days after delivery.`
        )
      }
      if (row.status === "return_window") {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `${name} is still in its return window; it can be paid from ${row.releasable_at}.`
        )
      }
      const amount =
        line.amount != null && Number.isFinite(Number(line.amount))
          ? Math.round(Number(line.amount) * 100) / 100
          : row.payable
      if (!(amount > 0)) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `${name} is already paid (₹${row.claimed} of ₹${row.amount} on payouts).`
        )
      }
      if (amount > row.payable + 0.005) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `${name}: ₹${amount} is more than the ₹${row.payable} still owed ` +
            `(₹${row.amount} for the sale, ₹${row.claimed} already on payouts).`
        )
      }
      return {
        order_id: line.order_id,
        label: name,
        amount,
        quantity: row.lines.reduce((s, l) => s + (Number(l.quantity) || 0), 0) || 1,
        cost_breakdown: {
          source: "store_sale",
          basis: line.amount != null ? "explicit_total" : "payable_remaining",
          order_amount: row.amount,
          claimed_before: row.claimed,
          goods: row.goods,
          maker_pay: row.maker_pay,
          refunded: row.refunded,
          order_currency: row.order_currency,
          fx_rate: row.fx_rate,
          delivered_at: row.delivered_at,
          lines: row.lines,
        },
      }
    })

    return new StepResponse(validated)
  }
)

/**
 * Decide what the payout is denominated in, once, before anything is priced.
 *
 * A step rather than a `transform` because it has to READ the partner, and the
 * precedence (explicit → partner's own → inr) belongs in one place — see
 * `lib/submission-currency`. Scattering it across callers is how two routes
 * come to disagree about what currency a partner is paid in.
 *
 * ⚠️ A partner whose `currency_code` is NULL is real (hrhandloom's is), so the
 * lookup failing to produce one is an expected path, not an error.
 */
const resolveSubmissionCurrencyStep = createStep(
  "resolve-submission-currency",
  async (
    input: { partner_id: string; currency?: string },
    { container }
  ) => {
    if (normaliseCurrency(input.currency)) {
      return new StepResponse(normaliseCurrency(input.currency))
    }

    let partnerCurrency: string | null = null
    try {
      const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "partner",
        fields: ["id", "currency_code"],
        filters: { id: input.partner_id },
      })
      partnerCurrency = (data || [])[0]?.currency_code ?? null
    } catch {
      // A partner we cannot read is not a reason to refuse the payout; it just
      // means we fall through to the default below.
      partnerCurrency = null
    }

    return new StepResponse(
      resolveSubmissionCurrency({
        explicit: input.currency,
        partnerCurrency,
      })
    )
  }
)

const createSubmissionRecordStep = createStep(
  "create-submission-record",
  async (
    input: {
      partner_id: string
      designs: ValidatedDesign[]
      tasks: ValidatedTask[]
      notes?: string
      documents?: Array<{ id?: string; url: string; filename?: string; mimeType?: string }>
      metadata?: Record<string, any>
      status?: "Draft" | "Pending"
      /**
       * What the payout is denominated in. Resolved by the workflow (explicit
       * → partner's own → inr) rather than defaulted here, so there is exactly
       * one place that decides it. See `lib/submission-currency`.
       */
      currency?: string
      runLines?: ValidatedRunLine[]
      inventoryLines?: ValidatedInventoryLine[]
      dropshipLines?: ValidatedDropshipLine[]
      storeSaleLines?: ValidatedStoreSaleLine[]
    },
    { container }
  ) => {
    const service: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )

    const designTotal = input.designs.reduce(
      (sum, d) => sum + d.estimated_cost,
      0
    )
    const taskTotal = input.tasks.reduce((sum, t) => sum + t.amount, 0)
    const runTotal = (input.runLines || []).reduce((sum, l) => sum + l.amount, 0)
    const inventoryTotal = (input.inventoryLines || []).reduce(
      (sum, l) => sum + l.amount,
      0
    )
    const dropshipTotal = (input.dropshipLines || []).reduce(
      (sum, l) => sum + l.amount,
      0
    )
    const storeSaleTotal = (input.storeSaleLines || []).reduce(
      (sum, l) => sum + l.amount,
      0
    )
    const total_amount =
      Math.round(
        (designTotal + taskTotal + runTotal + inventoryTotal + dropshipTotal + storeSaleTotal) * 100
      ) / 100

    if (
      input.designs.length +
        input.tasks.length +
        (input.runLines || []).length +
        (input.inventoryLines || []).length +
        (input.dropshipLines || []).length +
        (input.storeSaleLines || []).length ===
      0
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "At least one design, task, production run, inventory order, drop-ship order or store sale is required"
      )
    }

    // Drop-ship pay is computed in rupees (#2732); a payout in another
    // currency would add rupees to it as if they were that currency.
    if (
      (input.dropshipLines || []).length &&
      (normaliseCurrency(input.currency) || "inr") !== "inr"
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Drop-ship orders are paid in INR. Raise them on an INR payout."
      )
    }
    // Store-sale shares are computed in rupees too.
    if (
      (input.storeSaleLines || []).length &&
      (normaliseCurrency(input.currency) || "inr") !== "inr"
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Store sales are paid in INR. Raise them on an INR payout."
      )
    }

    // documents is typed as json() (Record<string, unknown>) in the model
    // but we store an array of document objects — cast at the service boundary
    // A Draft has not been submitted, so it carries no `submitted_at` — the
    // partner stamps that when they submit it.
    const status = input.status === "Draft" ? "Draft" : "Pending"

    const submission = await service.createPaymentSubmissions({
      partner_id: input.partner_id,
      status,
      total_amount,
      /**
       * 🔴 Was hardcoded `"inr"`. Every submission ever written was INR, so
       * nothing had exercised the alternative — but the retail payout for
       * order #79 is derived in USD and settled in rupees, and partners exist
       * whose own `currency_code` is NULL. Resolved upstream so a caller
       * stating a currency is not silently overridden by a default.
       */
      currency: normaliseCurrency(input.currency) || "inr",
      submitted_at: status === "Draft" ? null : new Date(),
      notes: input.notes || null,
      documents: (input.documents || null) as Record<string, unknown> | null,
      metadata: input.metadata || null,
    })

    // Design-sourced line items
    for (const design of input.designs) {
      await service.createPaymentSubmissionItems({
        source_type: "design",
        design_id: design.id,
        design_name: design.name,
        task_id: null,
        task_name: null,
        amount: design.estimated_cost,
        // What the total is made of, so a partner disputing a payment reads
        // "9 x 850" rather than a bare number. `unit_amount` is null when the
        // total was typed rather than derived — see resolveDesignLineAmount.
        quantity: design.quantity,
        unit_amount: design.unit_amount,
        cost_breakdown: design.cost_breakdown || null,
        /**
         * Per-piece prices, when the line has them (#1596). Cast at the service
         * boundary the same way `production_run_ids` is: the column is
         * `model.json()`, which types as an object, and what we store is an
         * ARRAY of `{ quantity, unit_amount }` bands.
         */
        rate_breakdown: (design.rate_breakdown ?? null) as unknown as
          | Record<string, unknown>
          | null,
        // Which finished runs this line paid for — the record that lets the
        // NEXT submission refuse to pay for them again.
        //
        // Cast at the service boundary the same way `documents` is: the column
        // is `model.json()`, which types as an object, and what we store is an
        // ARRAY of run ids (a design line can pay for several runs at once).
        production_run_ids: (design.production_run_ids ?? null) as unknown as
          | Record<string, unknown>
          | null,
        /**
         * Stated, never inferred later. A design line with no runs named is
         * `not_recorded` rather than `no_run`: the caller picked a DESIGN, and
         * a design is produced many times, so we have not been told there is
         * no run behind this money — only that nobody said which. #1565
         */
        run_provenance: design.production_run_ids?.length
          ? "recorded"
          : "not_recorded",
        submission_id: submission.id,
      })
    }

    // Task-sourced line items
    for (const task of input.tasks) {
      await service.createPaymentSubmissionItems({
        source_type: "task",
        design_id: null,
        design_name: null,
        task_id: task.id,
        task_name: task.title,
        amount: task.amount,
        // A task is billed as one piece of work, not per unit. Stated rather
        // than left to the column default so the row is unambiguous.
        quantity: 1,
        unit_amount: null,
        // A task is not production output; there is no run behind it. This is
        // the one case where a missing run is an ANSWER rather than a gap, so
        // it is the one case that may be read as "nothing billed here". #1565
        production_run_ids: null as unknown as Record<string, unknown> | null,
        run_provenance: "no_run" as const,
        cost_breakdown: task.cost_breakdown || null,
        submission_id: submission.id,
      })
    }

    /**
     * Run-sourced line items (#1612).
     *
     * `run_provenance` is `recorded` unconditionally: a run line exists BECAUSE
     * it names runs, and the validation step refuses one that does not. There
     * is no path here that leaves the provenance unknown.
     */
    for (const line of input.runLines || []) {
      await service.createPaymentSubmissionItems({
        source_type: "run",
        design_id: null,
        design_name: line.label,
        task_id: null,
        task_name: null,
        inventory_order_id: null,
        inventory_order_name: null,
        order_id: line.order_id,
        amount: line.amount,
        quantity: line.quantity,
        unit_amount: line.unit_amount,
        cost_breakdown: line.cost_breakdown || null,
        production_run_ids: line.run_ids as unknown as Record<
          string,
          unknown
        > | null,
        run_provenance: "recorded" as const,
        submission_id: submission.id,
      })
    }

    /**
     * Inventory-order line items (#1612).
     *
     * `no_run` because material we bought is not production output — there was
     * never a run behind it. This is the same case a task line is in: a missing
     * run here is an ANSWER, not a gap, and may safely be read as "no run
     * billed" (#1565).
     */
    for (const line of input.inventoryLines || []) {
      await service.createPaymentSubmissionItems({
        source_type: "inventory_order",
        design_id: null,
        design_name: null,
        task_id: null,
        task_name: null,
        inventory_order_id: line.inventory_order_id,
        inventory_order_name: line.inventory_order_name,
        order_id: null,
        amount: line.amount,
        quantity: line.quantity,
        unit_amount: null,
        cost_breakdown: line.cost_breakdown || null,
        production_run_ids: null as unknown as Record<string, unknown> | null,
        run_provenance: "no_run" as const,
        submission_id: submission.id,
      })
    }

    /**
     * Drop-ship line items (#2732). `no_run`: the supplier shipped stock it
     * already had; there is no run behind it. `order_id` is the claim key.
     */
    for (const line of input.dropshipLines || []) {
      await service.createPaymentSubmissionItems({
        source_type: "dropship",
        design_id: null,
        design_name: line.label,
        task_id: null,
        task_name: null,
        inventory_order_id: null,
        inventory_order_name: null,
        order_id: line.order_id,
        amount: line.amount,
        quantity: line.quantity,
        unit_amount: null,
        cost_breakdown: line.cost_breakdown || null,
        production_run_ids: null as unknown as Record<string, unknown> | null,
        run_provenance: "no_run" as const,
        submission_id: submission.id,
      })
    }

    /** Store-sale lines: the seller's share of a sale on their own store. */
    for (const line of input.storeSaleLines || []) {
      await service.createPaymentSubmissionItems({
        source_type: "store_sale",
        design_id: null,
        design_name: line.label,
        task_id: null,
        task_name: null,
        inventory_order_id: null,
        inventory_order_name: null,
        order_id: line.order_id,
        amount: line.amount,
        quantity: line.quantity,
        unit_amount: null,
        cost_breakdown: line.cost_breakdown || null,
        production_run_ids: null as unknown as Record<string, unknown> | null,
        run_provenance: "no_run" as const,
        submission_id: submission.id,
      })
    }

    /**
     * 🔴 The lines are read back and returned WITH the submission (#1616).
     *
     * `create` returned a submission with `items: []`, so the amount it had
     * just written was invisible until someone fetched the submission again.
     * That is how a ₹1,056.40 line went out against an offered ₹810 and was
     * caught only because a handoff happened to name the expected figure. An
     * amount that cannot be seen at the moment it is written cannot be checked
     * at the moment it is written.
     *
     * Best-effort: the submission and its lines are already committed by the
     * time this runs, and a failure to read them back must not roll back a
     * created payout.
     */
    try {
      ;(submission as any).items = await service.listPaymentSubmissionItems({
        submission_id: submission.id,
      })
    } catch {
      // Leave whatever the create returned; the submission itself is written.
    }

    return new StepResponse(submission, submission.id)
  },
  async (submissionId: string, { container }) => {
    if (!submissionId) return
    const service: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )
    await service.softDeletePaymentSubmissions(submissionId)
  }
)

// Step 3: Link submission to partner
const linkSubmissionToPartnerStep = createStep(
  "link-submission-to-partner",
  async (
    input: { submission_id: string; partner_id: string },
    { container }
  ) => {
    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link

    const link: LinkDefinition = {
      [PARTNER_MODULE]: { partner_id: input.partner_id },
      [PAYMENT_SUBMISSIONS_MODULE]: {
        payment_submission_id: input.submission_id,
      },
    }

    await remoteLink.create([link])
    return new StepResponse(link, link)
  },
  async (rollbackLink: LinkDefinition, { container }) => {
    if (!rollbackLink) return
    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link
    await remoteLink.dismiss([rollbackLink])
  }
)

// Step 4: Link submission to each design
const linkSubmissionToDesignsStep = createStep(
  "link-submission-to-designs",
  async (
    input: { submission_id: string; design_ids: string[] },
    { container }
  ) => {
    if (!input.design_ids?.length) {
      return new StepResponse<LinkDefinition[]>([], [])
    }

    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link

    const links: LinkDefinition[] = input.design_ids.map((design_id) => ({
      [PAYMENT_SUBMISSIONS_MODULE]: {
        payment_submission_id: input.submission_id,
      },
      [DESIGN_MODULE]: { design_id },
    }))

    await remoteLink.create(links)
    return new StepResponse(links, links)
  },
  async (rollbackLinks: LinkDefinition[], { container }) => {
    if (!rollbackLinks?.length) return
    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link
    await remoteLink.dismiss(rollbackLinks)
  }
)

// Step 5: Link submission to each task
const linkSubmissionToTasksStep = createStep(
  "link-submission-to-tasks",
  async (
    input: { submission_id: string; task_ids: string[] },
    { container }
  ) => {
    if (!input.task_ids?.length) {
      return new StepResponse<LinkDefinition[]>([], [])
    }

    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link

    const links: LinkDefinition[] = input.task_ids.map((task_id) => ({
      [PAYMENT_SUBMISSIONS_MODULE]: {
        payment_submission_id: input.submission_id,
      },
      [TASKS_MODULE]: { task_id },
    }))

    await remoteLink.create(links)
    return new StepResponse(links, links)
  },
  async (rollbackLinks: LinkDefinition[], { container }) => {
    if (!rollbackLinks?.length) return
    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link
    await remoteLink.dismiss(rollbackLinks)
  }
)

// Fire-and-forget event so subscribers (including the WhatsApp visual
// flow seeded by seed-partner-payment-status-flow.ts) can react. Done
// as the LAST step so a rollback in any earlier step skips the event.
// Event name follows the production-run convention so the wildcard
// trigger pattern `payment_submission.*` covers all status events.
const emitSubmissionCreatedStep = createStep(
  "emit-payment-submission-created",
  async (
    input: {
      submission_id: string
      partner_id: string
      total_amount: number | null
      currency: string | null
      status?: "Draft" | "Pending"
    },
    { container },
  ) => {
    const eventService = container.resolve(
      Modules.EVENT_BUS,
    ) as IEventBusModuleService

    // A Draft is not a submission the partner has made — telling them "we
    // received your payment request" would be a lie, and the run-completion
    // auto-draft fires on every completed run. It gets its own name, still
    // under the `payment_submission.*` wildcard the visual flow listens on;
    // that flow maps event names to templates explicitly and skips ones it
    // doesn't know, so a draft sends no WhatsApp until someone maps it.
    const name =
      input.status === "Draft"
        ? "payment_submission.drafted"
        : "payment_submission.created"

    await eventService.emit([
      {
        name,
        data: {
          payment_submission_id: input.submission_id,
          partner_id: input.partner_id,
          total_amount: input.total_amount,
          currency: input.currency,
          status: input.status ?? "Pending",
        },
      },
    ])
    return new StepResponse({ emitted: true })
  },
)

// Workflow
export const createPaymentSubmissionWorkflow = createWorkflow(
  "create-payment-submission",
  (input: CreatePaymentSubmissionInput) => {
    // The partner UI passes form-entered amounts via metadata so reviewers can
    // see original vs requested; honor them here as the submitted amounts.
    /**
     * The typed field wins; `metadata` is a fallback for callers that have not
     * moved yet.
     *
     * 🔴 The precedence direction matters. `metadata` accepts anything, so a
     * caller that states its intent in a typed field must not then be
     * overridden by a blob — that would put the untyped channel back in charge
     * of the money and hand #1557 its shape back. An explicit field replaces
     * the WHOLE map rather than merging key-by-key, for the same reason.
     *
     * ⚠️ The fallback is deliberately kept rather than deleted. Dropping the
     * metadata read outright would silently stop honouring any caller still
     * posting that way — their line would quietly re-price off the design's
     * stored cost, which is a money change nobody asked for. Near-miss keys are
     * refused at the route boundary instead, which is what kills the typo class.
     */
    const costOverrides = transform({ input }, (data) => {
      const moneyOf = (
        typed: Record<string, number> | undefined,
        legacy: unknown
      ) => (typed !== undefined ? typed : legacy)

      return {
        designs: sanitizeCostOverrides(
          moneyOf(data.input.cost_overrides, data.input.metadata?.design_cost_overrides)
        ),
        tasks: sanitizeCostOverrides(
          moneyOf(data.input.task_cost_overrides, data.input.metadata?.task_cost_overrides)
        ),
        designQuantities: sanitizeQuantities(
          moneyOf(data.input.quantities, data.input.metadata?.design_quantities)
        ),
        designUnitAmounts: sanitizeCostOverrides(
          moneyOf(data.input.unit_amounts, data.input.metadata?.design_unit_amounts)
        ),
      }
    })

    const validatedDesigns = validateDesignsForSubmissionStep({
      partner_id: input.partner_id,
      design_ids: input.design_ids || [],
      cost_overrides: costOverrides.designs,
      quantities: costOverrides.designQuantities,
      unit_amounts: costOverrides.designUnitAmounts,
      require_design_status: input.require_design_status,
      status: input.status,
      // Straight through as a typed input — see the field's docs for why this
      // one deliberately does not ride the metadata channel.
      production_run_ids: input.production_run_ids,
      // Per-piece prices, same reasoning: typed only, never via metadata.
      rate_breakdown: input.rate_breakdown,
    })

    const validatedTasks = validateTasksForSubmissionStep({
      partner_id: input.partner_id,
      task_ids: input.task_ids || [],
      cost_overrides: costOverrides.tasks,
    })

    // Resolved before the lines: a run line is converted into this currency.
    const currency = resolveSubmissionCurrencyStep({
      partner_id: input.partner_id,
      currency: input.currency,
    })

    const validatedRunLines = validateRunLinesStep({
      partner_id: input.partner_id,
      run_lines: input.run_lines || [],
      currency,
    })

    // Held from reading what is already claimed until this claim is written.
    // No key, no lock, when the submission bills no goods.
    const inventoryLockKey = transform({ input }, ({ input }) =>
      input.inventory_order_lines?.length
        ? inventoryClaimLockKey(input.partner_id)
        : undefined
    ) as any
    acquireLockStep({ key: inventoryLockKey, ...INVENTORY_CLAIM_LOCK })

    const validatedInventoryLines = validateInventoryOrderLinesStep({
      partner_id: input.partner_id,
      inventory_order_lines: input.inventory_order_lines || [],
    })

    const validatedDropshipLines = validateDropshipLinesStep({
      partner_id: input.partner_id,
      dropship_lines: input.dropship_lines || [],
    })

    const validatedStoreSaleLines = validateStoreSaleLinesStep({
      partner_id: input.partner_id,
      store_sale_lines: input.store_sale_lines || [],
    })

    const submission = createSubmissionRecordStep({
      partner_id: input.partner_id,
      designs: validatedDesigns,
      tasks: validatedTasks,
      notes: input.notes,
      documents: input.documents,
      metadata: input.metadata,
      status: input.status,
      currency,
      runLines: validatedRunLines,
      inventoryLines: validatedInventoryLines,
      dropshipLines: validatedDropshipLines,
      storeSaleLines: validatedStoreSaleLines,
    })
    releaseLockStep({ key: inventoryLockKey })

    linkSubmissionToPartnerStep({
      submission_id: submission.id,
      partner_id: input.partner_id,
    })

    linkSubmissionToDesignsStep({
      submission_id: submission.id,
      design_ids: input.design_ids || [],
    })

    linkSubmissionToTasksStep({
      submission_id: submission.id,
      task_ids: input.task_ids || [],
    })

    emitSubmissionCreatedStep({
      submission_id: submission.id,
      partner_id: input.partner_id,
      total_amount: submission.total_amount,
      currency: submission.currency,
      status: input.status,
    })

    return new WorkflowResponse({ submission })
  }
)
