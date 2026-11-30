import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { CONSUMPTION_LOG_MODULE } from "../modules/consumption_log"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { readRunAllocation } from "./production-run-allocation"
import {
  APPLIED_AT_KEY,
  APPLIED_LOCATION_KEY,
} from "../workflows/consumption-logs/lib/apply-to-inventory"
import {
  RUN_MATERIAL_SOURCE,
  describeReservationPlan,
  materialKey,
  planRunMaterialReservations,
  runMaterialExternalId,
  type ExistingReservation,
  type ReservationPlan,
} from "../workflows/production-runs/lib/run-material-reservations"

export type RunMaterialSyncResult = {
  production_run_id: string
  status: string | null
  plan: ReservationPlan
  summary: string
}

/**
 * Make a run's material reservations match what the run is owed RIGHT NOW.
 *
 * A reconciler, not an event handler: every caller (allocation edit, dispatch,
 * accept, start, complete, cancel, consumption applied) runs the same read →
 * plan → write, so the outcome depends only on the run's current state and a
 * replayed or out-of-order event cannot leave a stale hold behind.
 *
 * Callers treat it as best-effort. The run change it follows has already
 * happened; a failed hold is logged and the next call repairs it.
 */
export const syncRunMaterialReservations = async (
  container: MedusaContainer,
  productionRunId: string
): Promise<RunMaterialSyncResult> => {
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const inventoryService: any = container.resolve(Modules.INVENTORY)
  const consumptionService: any = container.resolve(CONSUMPTION_LOG_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const run = await runService.retrieveProductionRun(productionRunId)
  const status: string | null = run?.status ?? null

  const allocation = await readRunAllocation(container, productionRunId)

  const externalId = runMaterialExternalId(productionRunId)
  const rawExisting = await inventoryService.listReservationItems(
    { external_id: externalId } as any,
    { take: null }
  )
  // Re-checked in-app: if the module ever stops honouring the external_id
  // filter, an unfiltered list must not let us resize someone else's hold.
  const existing: ExistingReservation[] = ((rawExisting || []) as any[])
    .filter(
      (r) =>
        r?.external_id === externalId &&
        r?.metadata?.source === RUN_MATERIAL_SOURCE
    )
    .map((r) => ({
      id: r.id,
      inventory_item_id: r.inventory_item_id,
      location_id: r.location_id,
      quantity: Number(r.quantity ?? 0),
    }))

  // Material whose consumption has already come off stock at that location.
  const [logs] = await consumptionService.listAndCountConsumptionLogs(
    { production_run_id: productionRunId, is_committed: true },
    { take: null }
  )
  const appliedKeys = new Set<string>()
  for (const l of (logs || []) as any[]) {
    const at = l.inventory_applied_at ?? l.metadata?.[APPLIED_AT_KEY]
    const loc =
      l.inventory_applied_location_id ?? l.metadata?.[APPLIED_LOCATION_KEY]
    if (at && loc && l.inventory_item_id) {
      appliedKeys.add(materialKey(l.inventory_item_id, loc))
    }
  }

  // Free stock at each allocated shelf, with our own hold added back.
  const availableByKey: Record<string, number> = {}
  const itemIds = Array.from(
    new Set(allocation.map((a) => a.inventory_item_id).filter(Boolean))
  )
  if (itemIds.length) {
    const { data: levels } = await query.graph({
      entity: "inventory_level",
      fields: [
        "inventory_item_id",
        "location_id",
        "stocked_quantity",
        "reserved_quantity",
      ],
      filters: { inventory_item_id: itemIds },
    })
    for (const lv of (levels || []) as any[]) {
      const key = materialKey(lv.inventory_item_id, lv.location_id)
      availableByKey[key] =
        Number(lv.stocked_quantity ?? 0) - Number(lv.reserved_quantity ?? 0)
    }
    for (const r of existing) {
      const key = materialKey(r.inventory_item_id, r.location_id)
      if (key in availableByKey) {
        availableByKey[key] += r.quantity
      }
    }
  }

  const plan = planRunMaterialReservations({
    status,
    allocation: allocation.map((a) => ({
      inventory_item_id: a.inventory_item_id,
      planned_quantity: a.planned_quantity,
      location_id: a.location_id,
    })),
    existing,
    appliedKeys,
    availableByKey,
  })

  // Release first so a resize at a full shelf has the room it needs.
  if (plan.remove.length) {
    await inventoryService.deleteReservationItems(plan.remove.map((r) => r.id))
  }
  for (const u of plan.update) {
    await inventoryService.updateReservationItems({ id: u.id, quantity: u.quantity })
  }
  if (plan.create.length) {
    await inventoryService.createReservationItems(
      plan.create.map((c) => ({
        inventory_item_id: c.inventory_item_id,
        location_id: c.location_id,
        quantity: c.quantity,
        external_id: externalId,
        description: `Set aside for production run ${productionRunId}`,
        created_by: "system",
        metadata: {
          source: RUN_MATERIAL_SOURCE,
          run_material_for: productionRunId,
        },
      }))
    )
  }

  return {
    production_run_id: productionRunId,
    status,
    plan,
    summary: describeReservationPlan(plan),
  }
}

/** The same, swallowing errors — for subscribers and post-write hooks. */
export const syncRunMaterialReservationsSafely = async (
  container: MedusaContainer,
  productionRunId: string,
  origin: string
): Promise<RunMaterialSyncResult | null> => {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const result = await syncRunMaterialReservations(container, productionRunId)
    const p = result.plan
    if (p.create.length || p.update.length || p.remove.length || p.short.length) {
      logger.info(
        `[run-material-hold] ${productionRunId} (${origin}, ${result.status}): ${result.summary}`
      )
    }
    return result
  } catch (e: any) {
    logger.error(
      `[run-material-hold] ${productionRunId} (${origin}) failed: ${e?.message ?? e}`
    )
    return null
  }
}
