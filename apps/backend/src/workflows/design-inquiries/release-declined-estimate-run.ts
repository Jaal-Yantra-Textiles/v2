import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { alertAdmin } from "../../lib/payments/purchase-bill-payu"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { billRefundDue, nextBillStatus } from "../../modules/inventory_orders/lib/purchase-bill"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { cancelProductionRunCascade } from "../production-runs/lib/cancel-production-run-cascade"
import { ESTIMATE_RUN_SOURCE } from "./estimate-job-constants"
import { holdLaterStages } from "./later-stage-hold"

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

  const inquiries: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const response: any = await inquiries
    .retrieveDesignInquiryResponse(meta.design_inquiry_response_id)
    .catch(() => null)
  if (!response || response.production_run_id !== run.id) {
    return { released: false as const, reason: "already_released" }
  }

  if (run.parent_run_id) {
    await cancelProductionRunCascade(container, run.parent_run_id, "The maker declined the job")
  } else {
    await cancelProductionRunCascade(container, run.id, "The maker declined the job")
  }

  await inquiries.updateDesignInquiryResponses({
    id: response.id,
    accepted_at: null,
    production_run_id: null,
    metadata: {
      ...(response.metadata ?? {}),
      declined_run_id: run.id,
      declined_at: new Date().toISOString(),
    },
  })
  await inquiries.updateDesignInquiries({ id: meta.design_inquiry_id, status: "open" })

  const refund = await creditDeclinedJob(container, meta.purchase_bill_job_id, run.id)
  // A paid later stage that waited on this maker's pieces is held, never stranded.
  const heldStages = await holdLaterStages(container, run).catch(() => [] as string[])

  if (meta.producer_partner_id) {
    try {
      await createPartnerNotification(container, {
        partner_id: meta.producer_partner_id,
        title: "A maker declined the job",
        description:
          "The maker turned down the job from your accepted estimate. Your request is open again — accept another estimate or ask more makers." +
          (refund > 0 ? ` JYT will send back the ₹${refund.toLocaleString("en-IN")} you paid.` : ""),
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

/**
 * The maker turned down a PAID job: it comes off the producer's bill as a
 * `maker_declined` credit, which makes what they paid show as owed back.
 * Once per job (the job leaves `sent`). Returns the refund now due on the bill.
 */
async function creditDeclinedJob(container: any, jobId: string | undefined, runId: string): Promise<number> {
  if (!jobId) return 0
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const job: any = await bills.retrievePurchaseBillJob(jobId).catch(() => null)
  if (!job || job.status !== "sent") return 0
  await bills.updatePurchaseBillJobs({ id: job.id, status: "cancelled" })
  await bills.createPurchaseBillAdjustments({
    bill_id: job.bill_id,
    kind: "credit",
    reason: "maker_declined",
    amount: Number(job.amount),
    purchase_bill_job_id: job.id,
    notes: `The maker declined run ${runId}`,
  })
  const bill: any = await bills.retrievePurchaseBill(job.bill_id, { relations: ["payments", "adjustments"] })
  await bills.updatePurchaseBills({
    id: bill.id,
    status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []),
  })
  const due = billRefundDue(bill, bill.payments ?? [], bill.adjustments ?? [])
  if (due > 0) {
    await alertAdmin(
      container,
      "Refund due: maker declined a paid job",
      `The maker declined run ${runId}. Bill ${bill.id} now owes the producer ₹${due}. Send it back and record the refund on the bill.`
    )
  }
  return due
}
