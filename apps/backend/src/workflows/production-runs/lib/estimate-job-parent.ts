import { ESTIMATE_RUN_SOURCE } from "../../design-inquiries/estimate-job-constants"

/**
 * #2767 — a producer's run made by accepting a maker's estimate (#2753) is a
 * PARENT that only mirrors the maker's run (its child, `metadata.source =
 * partner.estimate_accepted`). The maker does the work; the parent completes
 * when the child does (inline cascade in complete-production-run). So nobody
 * starts, finishes or completes the parent directly.
 *
 * Read from the child, not a flag on the parent, so jobs made before this
 * existed are covered too.
 */
export async function findEstimateMakerRun(
  productionRunService: { listProductionRuns: (filters: any, config?: any) => Promise<any[]> },
  parentRunId: string
): Promise<any | null> {
  const children = await productionRunService
    .listProductionRuns({ parent_run_id: parentRunId } as any)
    .catch(() => [] as any[])
  return (
    (children || []).find(
      (c: any) => (c?.metadata as any)?.source === ESTIMATE_RUN_SOURCE
    ) ?? null
  )
}

export const ESTIMATE_PARENT_ACTION_MESSAGE =
  "This job is being made by the maker. It moves on its own as the maker starts, finishes and completes their run, so it can't be started, finished or completed here."
