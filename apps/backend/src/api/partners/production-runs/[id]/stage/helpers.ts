import { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../../../../modules/fullfilled_orders"
import { attachCarrierToTransfers, listRunTransfersWithCarrier } from "../../../../../modules/fullfilled_orders/lib/transfer-carrier"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import { HANDOVER_TO_RUN_KEY, isEstimateRun } from "../../../../../workflows/production-runs/lib/estimate-stage"
import { cleanIds } from "../../../../../workflows/production-runs/lib/run-dependencies"

/**
 * #2935 — who may act on a stage of a producer's quote job: the maker whose
 * run it is, or the producer who bought the job (stamped on the maker's run).
 * Anyone else gets a 404, never a 403 — don't confirm the run exists.
 */
export async function loadStageRunForPartner(req: AuthenticatedMedusaRequest, runId: string) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }
  const runs: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  const isMaker = run?.partner_id === partnerId
  const isProducer = run?.metadata?.producer_partner_id === partnerId
  if (!run || !isEstimateRun(run) || !(isMaker || isProducer)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} not found`)
  }
  return { run, partnerId, role: isMaker ? ("maker" as const) : ("producer" as const) }
}

/** Quote-job runs that wait on `runId` — the next stage(s). Not cancelled. */
export async function findNextStageRuns(scope: any, runId: string): Promise<any[]> {
  const pg: any = scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const out = await pg.raw(
    `select id, status, partner_id, metadata from production_runs
      where deleted_at is null and status <> 'cancelled'
        and depends_on_run_ids @> ?::jsonb`,
    [JSON.stringify([runId])]
  )
  return (out?.rows ?? []).filter((r: any) => isEstimateRun(r))
}

/** The pieces handed to `run` by its earlier stage(s), with carrier tracking. */
export async function listIncomingHandovers(scope: any, run: any) {
  const service: any = scope.resolve(FULLFILLED_ORDERS_MODULE)
  const lists = await Promise.all(
    cleanIds(run?.depends_on_run_ids).map((id) => listRunTransfersWithCarrier(service, id))
  )
  return lists.flat().filter((t: any) => t?.metadata?.[HANDOVER_TO_RUN_KEY] === run.id)
}

/** The pieces `run` has handed on to later stages. */
export async function listOutgoingHandovers(scope: any, runId: string) {
  const service: any = scope.resolve(FULLFILLED_ORDERS_MODULE)
  const all = await listRunTransfersWithCarrier(service, runId)
  return all.filter((t: any) => Boolean(t?.metadata?.[HANDOVER_TO_RUN_KEY]))
}

export async function partnerNames(scope: any, ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  const unique = Array.from(new Set(ids.filter(Boolean)))
  if (!unique.length) return names
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "partner", fields: ["id", "name"], filters: { id: unique } })
  for (const p of (data ?? []) as any[]) names.set(p.id, p.name)
  return names
}

/** Material lent to `runId` by the producer (#2935 S3), with carrier tracking. */
export async function listIncomingMaterials(scope: any, runId: string) {
  const service: any = scope.resolve(FULLFILLED_ORDERS_MODULE)
  const transfers: any[] = await service.listGoodsTransfers(
    { for_production_run_id: runId },
    { order: { created_at: "DESC" } }
  )
  const shipmentIds = Array.from(new Set(transfers.map((t) => t.shipment_id).filter(Boolean))) as string[]
  const shipments = shipmentIds.length
    ? await service.listInventoryShipments({ id: shipmentIds }).catch(() => [])
    : []
  return attachCarrierToTransfers(transfers, shipments)
}
