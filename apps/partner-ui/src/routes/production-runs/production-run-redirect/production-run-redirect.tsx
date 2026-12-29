import { Navigate, useParams } from "react-router-dom"

import { WaitingJob } from "../../../components/work-orders/waiting-job"
import { SingleColumnPageSkeleton } from "../../../components/common/skeleton"
import { usePartnerProductionRun } from "../../../hooks/api/partner-production-runs"
import { isWaitingStage } from "../../../lib/run-phase"

/**
 * #342 — `/production-runs/:id` is retired; design work-orders now open on the
 * unified order detail (`/orders/:id`). This resolves the legacy production run
 * to its unified order (via the order↔production_run link, surfaced as
 * `unified_order_id` on the detail response) and redirects. Bookmarks / external
 * links keep working.
 *
 * A later maker's job that still waits for the pieces has an order this maker
 * cannot open yet (they are linked to it when the job opens), so it is shown here.
 */
export const ProductionRunRedirect = () => {
  const { id } = useParams()
  const { production_run, unified_order_id, isPending, isError } = usePartnerProductionRun(
    id || ""
  )

  if (isPending) {
    return <SingleColumnPageSkeleton sections={2} showJSON={false} />
  }

  if (production_run && isWaitingStage(production_run)) {
    return <WaitingJob run={production_run} />
  }

  if (!isError && unified_order_id) {
    return <Navigate to={`/orders/${unified_order_id}`} replace />
  }

  // Pre-T2 legacy-only runs never projected into a unified order — fall back to
  // the unified design panel rather than a dead page.
  return <Navigate to="/orders/design" replace />
}
