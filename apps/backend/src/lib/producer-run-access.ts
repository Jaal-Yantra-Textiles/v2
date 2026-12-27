import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { homeLocationCandidates } from "../workflows/production-runs/lib/partner-location"

/**
 * The PRODUCER's side of a maker's run (shared producer ↔ maker flow).
 *
 * A producer who hired a maker owns the work but not the maker's run: the run
 * is the maker's (`partner_id`). The producer is recorded on it as
 * `metadata.producer_partner_id` (a run made from an accepted estimate), or is
 * the partner of its parent run (the producer's own run, `parent_run_id`).
 */

/** PURE: the producer recorded on the run itself, if any. */
export function producerOnRun(run: { metadata?: Record<string, any> | null } | null | undefined): string | null {
  const id = run?.metadata?.producer_partner_id
  return typeof id === "string" && id ? id : null
}

/**
 * The run, when `partnerId` is its producer. Anything else reads as missing
 * (404, never 403: do not confirm a run exists to someone it is not for).
 */
export async function retrieveRunForProducer(container: any, runId: string, partnerId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (run) {
    if (producerOnRun(run) === partnerId) return run
    if (run.parent_run_id) {
      const parent: any = await runs.retrieveProductionRun(run.parent_run_id).catch(() => null)
      if (parent?.partner_id === partnerId && run.partner_id !== partnerId) return run
    }
  }
  throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} not found`)
}

/** The partner's own warehouses (pickup-only addresses left out). */
export async function partnerOwnLocationIds(container: any, partnerId: string): Promise<string[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["stock_locations.id", "stock_locations.metadata"],
    filters: { id: partnerId },
  })
  return homeLocationCandidates<any>(data?.[0]?.stock_locations ?? [])
    .map((l: any) => l?.id)
    .filter(Boolean)
}
