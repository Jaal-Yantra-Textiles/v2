import type { EstimateRequest, MakerEstimate } from "../hooks/api/partner-estimate-requests"

/**
 * May the producer still ask this maker for a sample before their full order?
 * `ask`: yes. `paid`: no, the maker already has the whole job. Null: nothing to
 * say. The server has the last word (`assertSampleFirstAllowed`).
 */
export const sampleFirst = (
  request: EstimateRequest,
  estimate: MakerEstimate,
  all: EstimateRequest[]
): "ask" | "paid" | null => {
  if (request.purpose === "sample" || request.sample_of_request_id || request.cancelled_at) return null
  // Work in stages is approved one stage at a time: a sample of one of them is refused.
  if (request.after_request_id || all.some((r) => r.after_request_id === request.id && !r.cancelled_at)) return null
  const hasSample = all.some(
    (r) =>
      r.purpose === "sample" &&
      !r.cancelled_at &&
      r.facets.technique === request.facets.technique &&
      r.sample?.decision?.decision !== "stop"
  )
  if (hasSample) return null
  if (estimate.state === "firm") return estimate.total == null ? null : "ask"
  if (estimate.state !== "accepted") return null
  if (estimate.job) return ["sent_to_partner", "approved"].includes(estimate.job.maker_run_status) ? "paid" : null
  if (!estimate.bill) return null
  return estimate.bill.paid > 0 ? "paid" : estimate.bill.job_status === "awaiting_payment" ? "ask" : null
}

/** The ask form with the sample chosen, and the order, the work and the maker filled in. */
export const sampleFirstPath = (designId: string, responseId: string) =>
  `/designs/${designId}/estimate-request?sample_first=${encodeURIComponent(responseId)}`
