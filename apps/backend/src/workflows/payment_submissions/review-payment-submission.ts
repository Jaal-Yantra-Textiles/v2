import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
  when,
  transform,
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
import { INTERNAL_PAYMENTS_MODULE } from "../../modules/internal_payments"
import { PAYMENT_REPORTS_MODULE } from "../../modules/payment_reports"
import { PARTNER_MODULE } from "../../modules/partner"
import PaymentSubmissionsService from "../../modules/payment_submissions/service"
import InternalPaymentService from "../../modules/internal_payments/service"
import Payment_reportsService from "../../modules/payment_reports/service"
import PartnerPaymentMethodsLink from "../../links/partner-payment-methods-link"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { resolveSubmissionSource } from "./lib/submission-source"
import { estimatePayoutOverCap } from "./lib/estimate-payout-cap"
import { estimatePieceShare } from "../production-runs/lib/run-payable"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import {
  MAKER_PAYOUT_HOLD_MESSAGE,
  makerOwedOnJob,
  makerPayoutHold,
} from "../../modules/inventory_orders/lib/purchase-bill-job"
import { ESTIMATE_RUN_SOURCE } from "../design-inquiries/estimate-job-constants"
import { HELD_PAYOUT_BLOCK_MESSAGE } from "./lib/run-retention"
import { heldPayoutBlockFor } from "./lib/held-payout-block"
import { failureReportHoldFor } from "./lib/failure-report-hold"
import { DYE_JOB_SOURCE, DYE_PAYOUT_HOLD_MESSAGE, dyePayoutHold } from "../dye-jobs/lib/dye-job-rules"
import { rejectHeldTwinsStep } from "./lib/reject-held-twins-step"
import { readApprovalCheck, type ApprovalCheck } from "./lib/approval-check"
import { appliedCreditTotal, netPayoutAmount } from "./lib/applied-credits"
import { runJobShare } from "../../lib/estimate-job-share"
import { currencyByRun } from "../../lib/work-orders/own-currency"

export type ReviewPaymentSubmissionInput = {
  submission_id: string
  action: "approve" | "reject"
  reviewed_by: string
  rejection_reason?: string
  amount_override?: number
  payment_type?: "Bank" | "Cash" | "Digital_Wallet"
  paid_to_id?: string
  notes?: string
}

// Step 1: Validate submission is reviewable
const validateSubmissionForReviewStep = createStep(
  "validate-submission-for-review",
  async (input: { submission_id: string }, { container }) => {
    const service: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )

    const submissions = await service.listPaymentSubmissions(
      { id: [input.submission_id] },
      { relations: ["items"] }
    )

    const submission = submissions[0]
    if (!submission) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `Payment submission not found: ${input.submission_id}`
      )
    }

    const REVIEWABLE_STATUSES = ["Pending", "Under_Review"]
    if (!REVIEWABLE_STATUSES.includes(submission.status)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Submission cannot be reviewed in status "${submission.status}". Must be Pending or Under_Review.`
      )
    }

    return new StepResponse(submission)
  }
)

/**
 * #2766 — a dyer is paid only after the dyed fabric passed a check (colour,
 * shrinkage; founder 2026-12-09). The payout is drafted on completion like any
 * run's; approving it is what waits. Rejecting is never held.
 */
const assertDyeJobPayoutReleasedStep = createStep(
  "assert-dye-job-payout-released",
  async (input: { action: string; items: any[] }, { container }) => {
    if (input.action !== "approve") return new StepResponse({ checked: 0 })
    const runIds = Array.from(
      new Set(
        (input.items ?? []).flatMap((i: any) => (Array.isArray(i?.production_run_ids) ? i.production_run_ids : []))
      )
    ).filter(Boolean) as string[]
    if (!runIds.length) return new StepResponse({ checked: 0 })
    const runs: any[] = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns(
      { id: runIds },
      { select: ["id", "metadata"] }
    )
    const dyeRuns = runs.filter((r) => r?.metadata?.source === DYE_JOB_SOURCE)
    for (const run of dyeRuns) {
      const hold = dyePayoutHold(run.metadata?.dye_job)
      if (hold) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `This payout is for a dye job (run ${run.id}) and cannot be approved yet: ${DYE_PAYOUT_HOLD_MESSAGE[hold]}.`
        )
      }
    }
    return new StepResponse({ checked: dyeRuns.length })
  }
)

/**
 * #2753 QC — a maker's estimate job is paid only after the producer checked
 * the work AND paid their bill in full (founder, 2026-12-05). The payout is
 * drafted on completion like any run's; approving it is what waits.
 * Rejecting is never held.
 */
const assertEstimateJobPayoutReleasedStep = createStep(
  "assert-estimate-job-payout-released",
  async (input: { action: string; items: any[]; total_amount?: number | string | null; amount_override?: number | null }, { container }) => {
    if (input.action !== "approve") return new StepResponse({ checked: 0 })
    const runIds = Array.from(
      new Set(
        (input.items ?? []).flatMap((i: any) => (Array.isArray(i?.production_run_ids) ? i.production_run_ids : []))
      )
    ).filter(Boolean) as string[]
    if (!runIds.length) return new StepResponse({ checked: 0 })

    const runs: any[] = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns(
      { id: runIds },
      { select: ["id", "metadata", "quantity", "produced_quantity", "rejected_quantity", "arrived_quantity", "handed_over_quantity"] }
    )
    const estimateRuns = runs.filter((r) => r?.metadata?.source === ESTIMATE_RUN_SOURCE && r.metadata?.purchase_bill_job_id)
    if (!estimateRuns.length) return new StepResponse({ checked: 0 })

    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const owed = new Map<string, number>()
    for (const run of estimateRuns) {
      const job: any = await bills
        .retrievePurchaseBillJob(run.metadata.purchase_bill_job_id, { relations: ["bill", "bill.payments", "bill.adjustments", "checks"] })
        .catch(() => null)
      // Founder 2026-12-28: a maker whose job moved on (swapped out) is paid for
      // the pieces they made without waiting on the new maker's check.
      const swappedOut = !!job && job.production_run_id !== run.id
      const hold = swappedOut ? null : makerPayoutHold(job, job?.bill)
      if (hold) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `This payout is for a maker's estimate job (run ${run.id}) and cannot be approved yet: ${MAKER_PAYOUT_HOLD_MESSAGE[hold]}.`
        )
      }
      // A partial credit lowered what the maker is owed; a payout submitted
      // before it still carries the old figure.
      // Founder, 2026-12-28: and only for the pieces handed over (or arrived, or
      // made, before any count) — the same share the payout was drafted at.
      if (job) {
        const { fixed, pieces } = makerOwedOnJob(job, job.checks ?? [])
        owed.set(run.id, Math.round((fixed + pieces * runJobShare(run, job) * estimatePieceShare(run)) * 100) / 100)
      }
    }
    // Capped per job, and in all: it used to be capped only when the payout
    // carried exactly one estimate run.
    const over = estimatePayoutOverCap({
      items: input.items ?? [],
      owed,
      total_amount: input.total_amount,
      amount_override: input.amount_override,
    })
    if (over) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        over.run_id
          ? `This payout asks ₹${over.asked} for the maker's job on run ${over.run_id}, but the maker is owed ₹${over.owed} for it (after JYT's share and any partial credit).`
          : `This payout asks ₹${over.asked} but the maker is owed ₹${over.owed} (their jobs after JYT's share and any partial credit, plus any other lines). Approve it with amount_override ${over.owed}.`
      )
    }
    return new StepResponse({ checked: estimateRuns.length })
  }
)

/**
 * A payout still says the currency its work is in when it is approved: the
 * job's or its design's currency may have been corrected after it was raised.
 * Rejecting is never held, and nothing already approved comes through here.
 */
const assertPayoutCurrencyStep = createStep(
  "assert-payout-currency",
  async (input: { action: string; submission: any }, { container }) => {
    if (input.action !== "approve") return new StepResponse({ checked: 0 })
    const runIds = new Set<string>()
    for (const item of input.submission?.items ?? []) {
      // Converted at a recorded rate before 2026-12-29: the line says so itself.
      if (item?.cost_breakdown?.fx) continue
      const held = item?.source_type === "retention" ? [item?.cost_breakdown?.production_run_id] : []
      for (const id of [...(Array.isArray(item?.production_run_ids) ? item.production_run_ids : []), ...held]) {
        if (id) runIds.add(String(id))
      }
    }
    const currency = String(input.submission?.currency || "inr").toLowerCase()
    for (const [id, own] of await currencyByRun(container, [...runIds])) {
      if (own !== currency) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `This payout is in ${currency.toUpperCase()} but job ${id} is in ${own.toUpperCase()}. Amounts are never converted: ` +
            `reject it and raise it again in ${own.toUpperCase()}, or correct the currency on the job or its design.`
        )
      }
    }
    return new StepResponse({ checked: runIds.size })
  }
)

/**
 * #3095 — the HELD part of a run payout (retention) is paid only after its
 * hold ends AND no quality failure that is the maker's fault is still open or
 * in rework on the run: such a failure may yet take money from it. Rejecting
 * is never held.
 */
const assertHeldPayoutReleasedStep = createStep(
  "assert-held-payout-released",
  async (input: { action: string; submission: any }, { container }) => {
    if (input.action !== "approve") return new StepResponse({ checked: 0 })
    const block = await heldPayoutBlockFor(container, input.submission)
    if (block) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `This payout cannot be approved yet: ${HELD_PAYOUT_BLOCK_MESSAGE[block]}.`
      )
    }
    return new StepResponse({ checked: input.submission?.hold_reason ? 1 : 0 })
  }
)

/**
 * Founder, 2026-12-29: the maker's final payment waits while a producer's
 * report of failed pieces is open. Rejecting is never held.
 */
const assertNoOpenFailureReportStep = createStep(
  "assert-no-open-failure-report",
  async (input: { action: string; submission: any }, { container }) => {
    if (input.action !== "approve") return new StepResponse({ held: false })
    const hold = await failureReportHoldFor(container, input.submission)
    if (hold) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `This payout cannot be approved yet. ${hold}`)
    return new StepResponse({ held: false })
  }
)

// #3095 — what applied credits already discharged on this payout.
const loadAppliedCreditsStep = createStep(
  "load-applied-credits-for-payout",
  async (
    input: { submission_id: string; partner_id: string | null; total_amount: number | string | null; amount_override?: number | null },
    { container }
  ) => {
    const credited = await appliedCreditTotal(container as any, input.partner_id, input.submission_id)
    const total = Number(input.total_amount) || 0
    /**
     * Credits that swallow the whole payout (or more) are refused, never paid
     * as ₹0 or a negative figure — the payout's lines changed after the credit
     * was applied, and a human must sort out which is wrong. An explicit
     * `amount_override` is the FINAL amount paid and is never reduced again,
     * but it does not excuse credits larger than the payout.
     */
    if (credited > 0 && credited >= total - 0.005) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Credits applied to this payout (₹${credited}) are as large as or larger than the payout itself (₹${total}). Fix the payout or the credit before approving — nothing would be left to pay.`
      )
    }
    return new StepResponse(credited)
  }
)

/**
 * #1712 — what staff should know about the inventory orders this claim bills:
 * over the allowed amount, or already paid. Every approval door (screen, API,
 * WhatsApp) returns it. It warns and never stops an approval (founder,
 * 2026-12-29), so a failure to read it is reported instead of thrown.
 */
const readApprovalCheckStep = createStep(
  "read-approval-check",
  async (input: { submission_id: string; amount_override: number | null }, { container }) => {
    let check: ApprovalCheck | null
    try {
      check = await readApprovalCheck(container, input.submission_id, input)
    } catch (e: any) {
      container
        .resolve(ContainerRegistrationKeys.LOGGER)
        .error(`approval check failed for ${input.submission_id}: ${e?.message}`)
      check = {
        orders: [],
        warnings: [{ code: "not_checked", message: "The claim's limit and past payments could not be checked." }],
        needs_confirmation: true,
      }
    }
    return new StepResponse(check)
  }
)

// Step 2: Update submission status
const updateSubmissionStatusStep = createStep(
  "update-submission-status",
  async (
    input: {
      submission_id: string
      action: "approve" | "reject"
      reviewed_by: string
      rejection_reason?: string
      notes?: string
    },
    { container }
  ) => {
    const service: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )

    // Fetch previous state for compensation
    const [prev] = await service.listPaymentSubmissions({
      id: [input.submission_id],
    })

    const updateData: Record<string, any> = {
      id: input.submission_id,
      reviewed_at: new Date(),
      reviewed_by: input.reviewed_by,
    }

    if (input.action === "approve") {
      updateData.status = "Approved"
    } else {
      updateData.status = "Rejected"
      updateData.rejection_reason = input.rejection_reason || null
    }

    if (input.notes) {
      updateData.notes = input.notes
    }

    const updated = await service.updatePaymentSubmissions(updateData)

    return new StepResponse(updated, {
      submission_id: input.submission_id,
      previous_status: prev.status,
      previous_reviewed_at: prev.reviewed_at,
      previous_reviewed_by: prev.reviewed_by,
      previous_rejection_reason: prev.rejection_reason,
    })
  },
  async (rollbackData: any, { container }) => {
    if (!rollbackData) return
    const service: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )
    await service.updatePaymentSubmissions({
      id: rollbackData.submission_id,
      status: rollbackData.previous_status,
      reviewed_at: rollbackData.previous_reviewed_at,
      reviewed_by: rollbackData.previous_reviewed_by,
      rejection_reason: rollbackData.previous_rejection_reason,
    })
  }
)

/**
 * Step 3: resolve the payment METHOD this payout goes to, and record it on the
 * submission itself.
 *
 * 🔴 This step used to call `createPayments` and produce an `internal_payments`
 * row (#1636). It no longer does. One payout used to exist as three records
 * with three different answers to "has this partner been paid" — the submission
 * said Paid, the payment said Pending forever because nothing ever moved it,
 * and reconciliation said Settled. The submission is now the single payout
 * record. Historical `internal_payments` rows are left exactly where they are;
 * this only stops new ones being created.
 *
 * The method is still an `internal_payment_details` row — a payment METHOD, not
 * a payment record — so the dependency that survives is the correct one. It is
 * attached through the `payment_submission_paid_to_method` link rather than a
 * `paid_to_id` column, because the two models live in different modules.
 */
const resolvePaidToMethodStep = createStep(
  "resolve-paid-to-method",
  async (
    input: {
      submission_id: string
      partner_id: string
      paid_to_id?: string
    },
    { container }
  ) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any

    const { data: linkData } = await query.graph({
      entity: PartnerPaymentMethodsLink.entryPoint,
      fields: ["internal_payment_details_id"],
      filters: { partner_id: input.partner_id },
    })
    const methodIds = ((linkData || []) as any[]).map(
      (r) => r.internal_payment_details_id
    )

    const paymentService: InternalPaymentService = container.resolve(
      INTERNAL_PAYMENTS_MODULE
    )
    const methods = methodIds.length
      ? ((await paymentService.listPaymentDetails({ id: methodIds })) as any[])
      : []

    /**
     * Four branches, in order. The last one REFUSES rather than guessing.
     *
     * 🔴 The old code took `methods[0]` — whichever row the link query happened
     * to return first. In production Devdaru has four bank accounts, one per
     * employee, and three of them have received money at different times; two
     * more partners have two methods each. Taking the first row there does not
     * pay the wrong account, it pays the wrong PERSON. A partner with several
     * methods and no default is a question for the reviewer, not something to
     * resolve by ordering.
     */
    let resolved: any = null

    if (input.paid_to_id) {
      resolved = methods.find((m) => m.id === input.paid_to_id)
      if (!resolved) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Payment method ${input.paid_to_id} is not one of this partner's payment methods.`
        )
      }
    } else if (methods.some((m) => m.is_default)) {
      resolved = methods.find((m) => m.is_default)
    } else if (methods.length === 1) {
      resolved = methods[0]
    } else if (methods.length > 1) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Cannot approve payment: partner has ${methods.length} payment methods and none is marked default. ` +
          `Choose which one to pay, or mark one as the partner's default.`
      )
    }

    if (!resolved) {
      // Kept verbatim — approving a payout to a partner with no bank details
      // approves something that cannot be paid.
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Cannot approve payment: partner has no payment method configured. Ask the partner to add their bank/wallet details first."
      )
    }

    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link

    const link: LinkDefinition = {
      [PAYMENT_SUBMISSIONS_MODULE]: {
        payment_submission_id: input.submission_id,
      },
      [INTERNAL_PAYMENTS_MODULE]: {
        internal_payment_details_id: resolved.id,
      },
    }
    await remoteLink.create([link])

    return new StepResponse(
      {
        id: resolved.id,
        type: resolved.type as string,
        account_name: resolved.account_name as string,
      },
      link
    )
  },
  async (rollbackLink: LinkDefinition, { container }) => {
    if (!rollbackLink) return
    const remoteLink = container.resolve(
      ContainerRegistrationKeys.LINK
    ) as Link
    await remoteLink.dismiss([rollbackLink]).catch(() => {})
  }
)

/**
 * Where this payout's money came from, folded from the submission's LINES.
 *
 * A step of its own so reconciliation and the inventory-order link read the
 * same answer. Derived from the lines rather than accepted from the reviewer:
 * a review action knows nothing about provenance, and a source supplied by the
 * caller could contradict the lines it claims to describe.
 */
const resolveSubmissionSourceStep = createStep(
  "resolve-submission-source",
  async (input: { submission_id: string }, { container }) => {
    const service: PaymentSubmissionsService = container.resolve(
      PAYMENT_SUBMISSIONS_MODULE
    )

    const items = await service.listPaymentSubmissionItems({
      submission_id: input.submission_id,
    })

    return new StepResponse(resolveSubmissionSource(items as any[]))
  }
)

// Step 5: Create reconciliation record
const createReconciliationRecordStep = createStep(
  "create-reconciliation-record",
  async (
    input: {
      submission_id: string
      partner_id: string
      expected_amount: number
      actual_amount: number
      source_type: string | null
      source_id: string | null
    },
    { container }
  ) => {
    const service: Payment_reportsService = container.resolve(
      PAYMENT_REPORTS_MODULE
    )


    const discrepancy = input.actual_amount - input.expected_amount
    const status =
      Math.abs(discrepancy) < 0.01 ? "Matched" : "Discrepant"

    const reconciliation = await service.createPaymentReconciliations({
      // `reference_*` stays the record being reconciled; `source_*` says where
      // the money came from. Two facts, two columns — see the model.
      reference_type: "payment_submission",
      reference_id: input.submission_id,
      source_type: input.source_type,
      source_id: input.source_id,
      partner_id: input.partner_id,
      expected_amount: input.expected_amount,
      actual_amount: input.actual_amount,
      discrepancy,
      status,
      /**
       * 🔴 Vestigial for new payouts (#1636). `payment_id` was the only
       * traversable route from a submission to its payment, and #1634 had just
       * repaired a backfill to use it — but approval no longer creates a
       * payment row, so there is nothing to point at. Nothing is lost:
       * `reference_id` already names the submission, which IS the payout record
       * now. The column still resolves the 5 historical rows.
       */
      payment_id: null,
    })

    return new StepResponse(reconciliation, reconciliation.id)
  },
  async (reconciliationId: string, { container }) => {
    if (!reconciliationId) return
    const service: Payment_reportsService = container.resolve(
      PAYMENT_REPORTS_MODULE
    )
    await service.softDeletePaymentReconciliations(reconciliationId)
  }
)

// Emit a payment_submission.* event after a successful status change.
// Decoupled from the status-update step so emission only happens after
// the entire workflow path that produced the new status has succeeded
// — a rollback in any later step skips the event.
//
// Two events of interest in this workflow:
//   - payment_submission.rejected  → action=reject branch
//   - payment_submission.paid      → action=approve branch (after the
//                                    Approved → Paid transition below)
//
// We deliberately don't emit payment_submission.approved here: the
// approve path goes Approved → Paid in the same atomic workflow, so
// `.approved` would be a transient state the partner never observes.
// If a future change holds at Approved (e.g. for human payment review),
// add the event then.
//
// Note: each createStep call must produce a distinct step instance —
// a single step can't be invoked from two different `when()` branches
// in the same workflow ("Step X is already defined in workflow"). So
// the rejected and paid emitters share a small handler factory but
// land as two separate steps with their own ids.
type EmitInput = {
  event_name: string
  submission_id: string
  partner_id: string
  total_amount: number | null
  currency: string | null
  rejection_reason?: string | null
  payment_type?: string | null
  payment_id?: string | null
}
const emitHandler = async (input: EmitInput, { container }: any) => {
  const eventService = container.resolve(
    Modules.EVENT_BUS,
  ) as IEventBusModuleService
  await eventService.emit([
    {
      name: input.event_name,
      data: {
        payment_submission_id: input.submission_id,
        partner_id: input.partner_id,
        total_amount: input.total_amount,
        currency: input.currency,
        rejection_reason: input.rejection_reason ?? null,
        payment_type: input.payment_type ?? null,
        payment_id: input.payment_id ?? null,
      },
    },
  ])
  return new StepResponse({ emitted: true })
}
const emitRejectedEventStep = createStep("emit-payment-submission-rejected", emitHandler)

// Workflow
export const reviewPaymentSubmissionWorkflow = createWorkflow(
  "review-payment-submission",
  (input: ReviewPaymentSubmissionInput) => {
    const submission = validateSubmissionForReviewStep({
      submission_id: input.submission_id,
    })

    assertDyeJobPayoutReleasedStep(
      transform({ submission, input }, ({ submission, input }) => ({
        action: input.action,
        items: (submission as any).items ?? [],
      }))
    )

    assertEstimateJobPayoutReleasedStep(
      transform({ submission, input }, ({ submission, input }) => ({
        action: input.action,
        items: (submission as any).items ?? [],
        total_amount: (submission as any).total_amount ?? null,
        amount_override: input.amount_override ?? null,
      }))
    )

    assertHeldPayoutReleasedStep(
      transform({ submission, input }, ({ submission, input }) => ({
        action: input.action,
        submission,
      }))
    )

    assertNoOpenFailureReportStep(
      transform({ submission, input }, ({ submission, input }) => ({
        action: input.action,
        submission,
      }))
    )

    assertPayoutCurrencyStep(
      transform({ submission, input }, ({ submission, input }) => ({
        action: input.action,
        submission,
      }))
    )

    const isApproval = transform(input, (i) => i.action === "approve")

    const approvalCheck = when("approval-check", isApproval, (val) => val).then(() =>
      readApprovalCheckStep({
        submission_id: input.submission_id,
        amount_override: transform(input, (i) => i.amount_override ?? null),
      })
    )

    updateSubmissionStatusStep({
      submission_id: input.submission_id,
      action: input.action,
      reviewed_by: input.reviewed_by,
      rejection_reason: input.rejection_reason,
      notes: input.notes,
    })

    /**
     * 🔴 #3095 — credits applied to this payout come OFF what it pays. They
     * used to be read only by the ledger, so a ₹3,360 owed credit applied to a
     * ₹6,000 payout still paid ₹6,000 and the debt was never collected.
     */
    const credited = when(isApproval, (val) => val).then(() =>
      loadAppliedCreditsStep({
        submission_id: input.submission_id,
        partner_id: submission.partner_id,
        total_amount: submission.total_amount,
        amount_override: input.amount_override ?? null,
      })
    )
    const expectedAmount = transform({ submission, credited }, (data) =>
      netPayoutAmount(data.submission.total_amount, Number(data.credited ?? 0))
    )
    // An explicit override is the FINAL figure paid — never reduced by credits
    // again (staff typed the reduced figure before credits lowered it themselves).
    const paymentAmount = transform(
      { expectedAmount, input },
      (data) => data.input.amount_override ?? data.expectedAmount
    )

    const paidToMethod = when(isApproval, (val) => val).then(() =>
      resolvePaidToMethodStep({
        submission_id: input.submission_id,
        partner_id: submission.partner_id,
        paid_to_id: input.paid_to_id,
      })
    )

    const source = when(isApproval, (val) => val).then(() =>
      resolveSubmissionSourceStep({ submission_id: input.submission_id })
    )

    when(isApproval, (val) => val).then(() =>
      createReconciliationRecordStep({
        submission_id: input.submission_id,
        partner_id: submission.partner_id,
        expected_amount: expectedAmount,
        actual_amount: paymentAmount,
        source_type: source!.source_type,
        source_id: source!.source_id,
      })
    )

    /**
     * ⚠️ The payment → inventory-order link is deliberately gone (#1636).
     *
     * It was wired so an inventory order could show the payout it paid for, but
     * it drew its edge from the `internal_payments` row that approval no longer
     * creates. Nothing regresses: #1625 made payouts reachable from the order
     * through the submission's LINES, which is why Neelkala's order already showed
     * its ₹30,000 with no such link present. `links/inventory-orders-internal-
     * payments.ts` stays declared for the historical rows.
     */

    /**
     * 🔴 Approval STOPS at `Approved` (#1639). It used to continue to `Paid`
     * in the same atomic workflow, and `payment_submission.paid` fired here.
     *
     * Production said that was untrue. All five reconciliations carry a real
     * `settled_at`, and the gap from approval to settlement was 13 seconds,
     * 8 minutes, 2 days, 6 days and **34 days**. For 34 days one payout read
     * `Paid` and the partner had been told over WhatsApp they had been paid,
     * while the money had not moved.
     *
     * `Paid` and `paid_at` are written by settling the reconciliation now —
     * an action prod performs on 5 of 5 payouts, unlike the `internal_payments`
     * row approval used to create, which was left `Pending` 5 times out of 5.
     * The discipline was never missing; it was being spent on the record that
     * had a UI.
     *
     * No `payment_submission.approved` event replaces it: there is no WhatsApp
     * template for one, and inventing a notification is a separate decision
     * from removing an untrue one.
     */

    // Rejection branch: status is now Rejected. Fire the event so the
    // partner gets notified with the reason.
    const isRejection = transform(input, (i) => i.action === "reject")
    // #3095 — a rejected pay-now payout takes its held twin with it.
    when(isRejection, (val) => val).then(() =>
      rejectHeldTwinsStep({ submission_id: input.submission_id, why: "rejected" })
    )
    when(isRejection, (val) => val).then(() =>
      emitRejectedEventStep({
        event_name: "payment_submission.rejected",
        submission_id: input.submission_id,
        partner_id: submission.partner_id,
        total_amount: submission.total_amount,
        currency: submission.currency,
        rejection_reason: input.rejection_reason ?? null,
      })
    )

    return new WorkflowResponse({ submission, paid_to: paidToMethod, approval_check: approvalCheck })
  }
)
