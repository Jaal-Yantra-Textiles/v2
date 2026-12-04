import { createPartnerNotification } from "../../lib/notifications/create-partner-notification"
import { DESIGN_INQUIRY_MODULE } from "../../modules/design_inquiry"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import { cancelProductionRunCascade } from "../production-runs/lib/cancel-production-run-cascade"
import { ESTIMATE_RUN_SOURCE } from "./accept-estimate"

/**
 * #2753 S2d — undo an accepted estimate whose maker declined the job.
 *
 *  - cancels the producer's run and, with it, the maker's (one cascade, so
 *    tasks, the work-order mirror and reservations all follow);
 *  - releases the acceptance and reopens the request, so the producer can
 *    take another maker's firm estimate;
 *  - marks THIS maker's estimate as turned down, so it cannot be re-accepted;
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

  if (meta.producer_partner_id) {
    try {
      await createPartnerNotification(container, {
        partner_id: meta.producer_partner_id,
        title: "A maker declined the job",
        description:
          "The maker turned down the job from your accepted estimate. Your request is open again — accept another estimate or ask more makers.",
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
  return { released: true as const, response_id: response.id, inquiry_id: meta.design_inquiry_id }
}
