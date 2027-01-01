import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk"

import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { declineReasonForProducer } from "../../lib/decline-run"
import { alertAdmin } from "../../lib/payments/purchase-bill-payu"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { inspectionToReturn } from "../../modules/inventory_orders/lib/inspection-fee"
import { billRefundDue, nextBillStatus } from "../../modules/inventory_orders/lib/purchase-bill"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { cancelProductionRunCascade } from "../production-runs/lib/cancel-production-run-cascade"
import { ESTIMATE_RUN_SOURCE } from "./estimate-job-constants"
import { holdLaterStages } from "./later-stage-hold"
import { formatMoney } from "../inventory_orders/lib/order-whatsapp-text"

/**
 * #2753 S2d — undo an accepted estimate whose maker declined the job.
 *
 *  - cancels the producer's run and, with it, the maker's (one cascade, so
 *    tasks, the work-order mirror and reservations all follow);
 *  - releases the acceptance and reopens the request, so the producer can
 *    take another maker's firm estimate;
 *  - marks THIS maker's estimate as turned down, so it cannot be re-accepted;
 *  - #2753 S2e: cancels the job on the producer's bill and credits its amount,
 *    so the money they paid shows as owed back (the admin refunds it with the
 *    bill's existing refund action, and is told to);
 *  - tells the producer.
 *
 * Idempotent: a run that is not an estimate run, or already released, is a
 * no-op. Returns what it did.
 */
export async function releaseDeclinedEstimateRun(container: any, runId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  const meta = run?.metadata ?? {}
  if (!run || meta.source !== ESTIMATE_RUN_SOURCE || !meta.design_inquiry_response_id) {
    return { released: false as const, reason: "not_an_estimate_run" }
  }

  // Read before the cancel below writes over it.
  const why = declineReasonForProducer(run.cancelled_reason)
  const whyText = why ? ` Their reason: ${why.replace(/[.!?\s]+$/, "")}.` : ""

  // A maker who took over a swapped job (founder 2026-12-28) declined it: the
  // job is NOT released — the first maker may still hold pieces of it, and the
  // producer already paid for the rest at the agreed rate. Nothing moves; the
  // producer picks another maker (swap-maker allows it at once).
  if (meta.swapped_from_run_id) {
    if (meta.producer_partner_id) {
      await createPartnerNotification(container, {
        partner_id: meta.producer_partner_id,
        title: "The new maker turned the job down",
        description:
          `The maker you moved the job to declined it.${whyText} Nothing changed on your bill — pick another maker for the remaining pieces (you can swap again straight away).`,
        url: `/production-runs/${run.id}`,
        resource_type: "production_run",
        resource_id: run.id,
        trigger_type: "estimate_swapped_run_declined",
        idempotency_key: `estimate_swapped_run_declined:${run.id}`,
      } as any).catch(() => null)
    }
    return { released: false as const, reason: "swapped_run_declined" }
  }

  const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const response: any = await inquiries
    .retrieveDesignInquiryResponse(meta.design_inquiry_response_id)
    .catch(() => null)
  if (!response || response.production_run_id !== run.id) {
    return { released: false as const, reason: "already_released" }
  }

  // The record changes, all or nothing (#3109 follow-up): release the
  // acceptance, reopen the request, take the job off the bill — then cancel
  // the runs, which is last because a cancel cascade cannot be undone.
  const out: any = await releaseDeclinedEstimateRunWorkflow(container).run({
    input: {
      run_id: run.id,
      cascade_run_id: run.parent_run_id ?? run.id,
      response_id: response.id,
      response_metadata: response.metadata ?? {},
      decline_reason: why,
      accepted_at: response.accepted_at ?? null,
      inquiry_id: meta.design_inquiry_id,
      job_id: meta.purchase_bill_job_id ?? null,
    },
    throwOnError: false,
  })
  if (out.errors?.length) {
    const err = out.errors[0]?.error
    throw err instanceof Error ? err : new MedusaError(err?.type ?? MedusaError.Types.UNEXPECTED_STATE, err?.message ?? String(err))
  }
  if (out.result?.released === false) {
    return { released: false as const, reason: "already_released" }
  }
  const { due: refund, text: refundText } = await refundDueAfterDecline(container, out.result?.credit ?? null, run.id)
  // A paid later stage that waited on this maker's pieces is held, never stranded.
  const heldStages = await holdLaterStages(container, run).catch(() => [] as string[])

  if (meta.producer_partner_id) {
    try {
      await createPartnerNotification(container, {
        partner_id: meta.producer_partner_id,
        title: "A maker declined the job",
        description:
          `The maker turned down the job from your accepted estimate.${whyText} Your request is open again — accept another estimate or ask more makers.` +
          (refund > 0 ? ` JYT will send back the ${refundText} you paid.` : ""),
        url: `/designs/${run.design_id}`,
        resource_type: "design_inquiry",
        resource_id: meta.design_inquiry_id,
        trigger_type: "estimate_run_declined",
        idempotency_key: `estimate_run_declined:${run.id}`,
      } as any)
    } catch {
      /* best-effort */
    }
  }
  return {
    released: true as const,
    response_id: response.id,
    inquiry_id: meta.design_inquiry_id,
    refund_due: refund,
    held_later_stage_run_ids: heldStages,
  }
}

type ReleasedAcceptance = { response_id: string; run_id: string; metadata: Record<string, unknown>; accepted_at: string | Date | null }

type CreditUndo = { job_id: string; adjustment_id: string; bill_id: string; bill_status: string }
type CreditOut = { bill_id: string } | null

type ReleaseInput = {
  run_id: string
  cascade_run_id: string
  response_id: string
  response_metadata: Record<string, unknown>
  /** Why, as the producer reads it on the estimate. */
  decline_reason?: string | null
  /** The acceptance time, put back exactly if a later step fails. */
  accepted_at: string | Date | null
  inquiry_id: string
  job_id: string | null
}

/**
 * Step 1 — release the acceptance, conditionally: only while it still names
 * this run, so two declines (or a decline racing a withdraw) release once.
 * Undo: the acceptance as it was.
 */
export const releaseAcceptanceStep = createStep(
  "release-declined-estimate-acceptance",
  async (input: ReleaseInput, { container }) => {
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const metadata = { ...(input.response_metadata ?? {}), declined_run_id: input.run_id, declined_at: new Date().toISOString(), declined_reason: input.decline_reason ?? null }
    const won = await pg.raw(
      `update design_inquiry_response set accepted_at = null, production_run_id = null, metadata = ?::jsonb, updated_at = now()
        where id = ? and production_run_id = ? and deleted_at is null returning id`,
      [JSON.stringify(metadata), input.response_id, input.run_id]
    )
    if (!(won?.rows ?? []).length) return new StepResponse<boolean, ReleasedAcceptance | null>(false, null)
    return new StepResponse<boolean, ReleasedAcceptance | null>(true, {
      response_id: input.response_id,
      run_id: input.run_id,
      metadata: input.response_metadata,
      accepted_at: input.accepted_at,
    })
  },
  async (prev, { container }) => {
    if (!prev) return
    const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await pg.raw(
      `update design_inquiry_response set accepted_at = ?, production_run_id = ?, metadata = ?::jsonb, updated_at = now()
        where id = ? and production_run_id is null`,
      [prev.accepted_at, prev.run_id, JSON.stringify(prev.metadata ?? {}), prev.response_id]
    )
  }
)

/** Step 2 — the request is open again. Undo: its status before. */
export const reopenInquiryStep = createStep(
  "reopen-declined-estimate-inquiry",
  async (input: { inquiry_id: string; released: boolean }, { container }) => {
    if (!input.released) return new StepResponse<boolean, { id: string; status: string } | null>(false, null)
    const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
    const before: any = await inquiries.retrieveDesignInquiry(input.inquiry_id)
    await inquiries.updateDesignInquiries({ id: input.inquiry_id, status: "open" })
    return new StepResponse<boolean, { id: string; status: string } | null>(true, { id: input.inquiry_id, status: before.status as string })
  },
  async (prev, { container }) => {
    if (!prev) return
    await (container.resolve(DESIGN_INQUIRY_MODULE) as any).updateDesignInquiries({ id: prev.id, status: prev.status })
  }
)

/**
 * Step 3 — a PAID job comes off the producer's bill: cancelled, credited
 * (`maker_declined`), bill status refreshed. Once per job (it leaves `sent`).
 * Undo: the credit deleted, the job and bill back to their old status.
 */
export const creditDeclinedJobStep = createStep(
  "credit-declined-estimate-job",
  async (input: { job_id: string | null; run_id: string; released: boolean }, { container }) => {
    if (!input.released || !input.job_id) return new StepResponse<CreditOut, CreditUndo | null>(null, null)
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    const job: any = await bills.retrievePurchaseBillJob(input.job_id).catch(() => null)
    if (!job || job.status !== "sent") return new StepResponse<CreditOut, CreditUndo | null>(null, null)
    const billBefore: any = await bills.retrievePurchaseBill(job.bill_id)
    await bills.updatePurchaseBillJobs({ id: job.id, status: "cancelled" })
    const adj = await bills.createPurchaseBillAdjustments({
      bill_id: job.bill_id,
      kind: "credit",
      reason: "maker_declined",
      // The inspection goes back with the work: nothing was inspected.
      amount: Number(job.amount) + inspectionToReturn(job),
      purchase_bill_job_id: job.id,
      notes: `The maker declined run ${input.run_id}`,
    })
    const bill: any = await bills.retrievePurchaseBill(job.bill_id, { relations: ["payments", "adjustments"] })
    await bills.updatePurchaseBills({ id: bill.id, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) })
    return new StepResponse<CreditOut, CreditUndo | null>(
      { bill_id: job.bill_id as string },
      { job_id: job.id as string, adjustment_id: adj.id as string, bill_id: job.bill_id as string, bill_status: billBefore.status as string }
    )
  },
  async (prev, { container }) => {
    if (!prev) return
    const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
    await bills.deletePurchaseBillAdjustments(prev.adjustment_id)
    await bills.updatePurchaseBillJobs({ id: prev.job_id, status: "sent" })
    await bills.updatePurchaseBills({ id: prev.bill_id, status: prev.bill_status })
  }
)

/** Step 4 — cancel the producer's run and the maker's (one cascade). Last: it cannot be undone. */
const cancelDeclinedRunsStep = createStep(
  "cancel-declined-estimate-runs",
  async (input: { cascade_run_id: string; released: boolean }, { container }) => {
    if (input.released) await cancelProductionRunCascade(container, input.cascade_run_id, "The maker declined the job")
    return new StepResponse(true)
  }
)

export const releaseDeclinedEstimateRunWorkflow = createWorkflow(
  "release-declined-estimate-run",
  (input: ReleaseInput) => {
    const released = releaseAcceptanceStep(input)
    reopenInquiryStep(transform({ input, released }, ({ input, released }) => ({ inquiry_id: input.inquiry_id, released: !!released })))
    const credit = creditDeclinedJobStep(
      transform({ input, released }, ({ input, released }) => ({ job_id: input.job_id, run_id: input.run_id, released: !!released }))
    )
    cancelDeclinedRunsStep(transform({ input, released }, ({ input, released }) => ({ cascade_run_id: input.cascade_run_id, released: !!released })))
    return new WorkflowResponse({ released, credit })
  }
)

/** After the decline: what the producer paid that is now owed back, and the admin told. Never throws. */
async function refundDueAfterDecline(container: any, credit: { bill_id: string } | null, runId: string): Promise<{ due: number; text: string }> {
  if (!credit) return { due: 0, text: "" }
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const bill: any = await bills.retrievePurchaseBill(credit.bill_id, { relations: ["payments", "adjustments"] })
  const due = billRefundDue(bill, bill.payments ?? [], bill.adjustments ?? [])
  const text = formatMoney(due, bill.currency_code)
  if (due > 0) {
    await alertAdmin(
      container,
      "Refund due: maker declined a paid job",
      `The maker declined run ${runId}. Bill ${bill.id} now owes the producer ${text}. Send it back and record the refund on the bill.`
    )
  }
  return { due, text }
}
