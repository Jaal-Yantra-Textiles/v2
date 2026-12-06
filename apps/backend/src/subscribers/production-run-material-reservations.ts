import { SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"

import { syncLoanReturnsSafely } from "../lib/material-loans"
import { syncRunMaterialReservationsSafely } from "../lib/run-material-reservations"

/**
 * Keep a run's issued materials set aside while the run is live.
 *
 * Every lifecycle step that changes whether the material is still promised
 * re-runs the same reconciler: sent/accepted/started hold it, completed and
 * cancelled release it, a decline (→ awaiting_reassignment) keeps it for the
 * next partner. The reconciler reads the run's CURRENT status rather than
 * trusting the event, so a late or replayed event cannot resurrect a hold.
 */
export default async function productionRunMaterialReservations({
  event,
  container,
}: SubscriberArgs<{ id?: string; production_run_id?: string }>) {
  const runId = event.data?.production_run_id || event.data?.id
  if (!runId) {
    return
  }
  await syncRunMaterialReservationsSafely(container, String(runId), event.name)
  // A completed or cancelled run drafts the trip home for any material on
  // loan to it (a no-op for a live run, or one with no loans).
  await syncLoanReturnsSafely(container, String(runId), event.name)
}

export const config: SubscriberConfig = {
  event: [
    "production_run.sent_to_partner",
    "production_run.accepted",
    "production_run.started",
    "production_run.completed",
    "production_run.cancelled",
    "production_run.declined",
  ],
}
