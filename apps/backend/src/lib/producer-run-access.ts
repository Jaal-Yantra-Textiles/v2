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

/** The run, when `partnerId` makes it (or was given it by its maker). Anyone else: 404. */
export async function retrieveRunForMaker(container: any, runId: string, partnerId: string) {
  const run: any = await container
    .resolve(PRODUCTION_RUNS_MODULE)
    .retrieveProductionRun(runId)
    .catch(() => null)
  if (run && (run.partner_id === partnerId || run.sub_partner_id === partnerId)) return run
  throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} not found`)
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

/** JYT's own (core) warehouses. Empty where the module is not loaded. */
async function jytCoreLocationIds(container: any, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  try {
    const svc: any = container.resolve("location_ownership")
    const rows = await svc.listLocationOwnerships({ stock_location_id: ids, is_core: true }, { take: null })
    return new Set((rows ?? []).map((r: any) => r.stock_location_id).filter(Boolean))
  } catch {
    return new Set()
  }
}

/**
 * The partner's own warehouses: pickup-only addresses left out, and never
 * JYT's own (core) warehouse even when it is linked to the partner by mistake
 * — a producer must not point a maker's goods at JYT's stock (#3131 r2; the
 * same rule partner inventory follows).
 */
export async function partnerOwnLocations(container: any, partnerId: string): Promise<PartnerOwnLocation[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["stock_locations.id", "stock_locations.name", "stock_locations.metadata", "stock_locations.address.city"],
    filters: { id: partnerId },
  })
  const rows = homeLocationCandidates<any>(data?.[0]?.stock_locations ?? []).filter((l: any) => l?.id)
  const core = await jytCoreLocationIds(container, rows.map((l: any) => l.id))
  return rows
    .filter((l: any) => !core.has(l.id))
    .map((l: any) => ({ id: l.id as string, name: (l.name ?? null) as string | null, city: (l.address?.city ?? null) as string | null }))
}

export type PartnerOwnLocation = { id: string; name: string | null; city: string | null }

/** The ids of `partnerOwnLocations`. */
export async function partnerOwnLocationIds(container: any, partnerId: string): Promise<string[]> {
  return (await partnerOwnLocations(container, partnerId)).map((l) => l.id)
}

/**
 * The run, when `partnerId` is its maker (`partner_id`) or the producer who
 * hired that maker. Used where both may act on the run — photos (founder
 * 2026-12-28: producers can put photos on their job's runs too). Anyone else
 * reads as missing (404).
 */
export async function retrieveRunForMakerOrProducer(container: any, runId: string, partnerId: string) {
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (run && run.partner_id === partnerId) return run
  return retrieveRunForProducer(container, runId, partnerId)
}
