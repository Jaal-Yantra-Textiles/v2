import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/utils"
import { emitEventStep } from "@medusajs/medusa/core-flows"
import { CONSUMPTION_LOG_MODULE } from "../../modules/consumption_log"
import ConsumptionLogService from "../../modules/consumption_log/service"
import { RAW_MATERIAL_MODULE } from "../../modules/raw_material"
import { resolveCommitScope } from "./lib/consumption-anchor"
import { pickCostSetters } from "./lib/consumed-at"

/**
 * What to commit, scoped by ONE anchor.
 *
 * 🔴 `production_run_id` and `product_id` exist because committing was
 * design-only, and `is_committed` is what `apply-to-inventory` requires before
 * it will deduct stock. A product-only log could therefore be written and then
 * never committed and never applied — recorded, but inert. A source of
 * consumption without a commit path is a dead end by construction.
 */
/**
 * #2406 — fired once a commit lands. `consumption-committed-apply-to-inventory`
 * listens and takes exactly these logs off OUR stock; committing itself stays
 * cost-only (see `propagateCostsStep`), so this is the one place the deduction
 * is triggered from — the admin run/design routes and a partner completing a
 * run all commit through this workflow.
 */
export const CONSUMPTION_COMMITTED_EVENT = "consumption_log.committed"

export type CommitConsumptionInput = {
  design_id?: string
  production_run_id?: string
  product_id?: string
  log_ids?: string[]
  commit_all?: boolean
}

const fetchUncommittedLogsStep = createStep(
  "commit-consumption-fetch-logs",
  async (input: CommitConsumptionInput, { container }) => {
    const service: ConsumptionLogService = container.resolve(CONSUMPTION_LOG_MODULE)

    const scope = resolveCommitScope(input)
    if (!scope.ok) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, scope.error)
    }

    const filters: Record<string, any> = {
      ...scope.filters,
      is_committed: false,
    }

    if (input.log_ids?.length && !input.commit_all) {
      filters.id = input.log_ids
    }

    const [logs] = await service.listAndCountConsumptionLogs(filters, {
      take: null,
    })

    if (!logs.length) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `No uncommitted consumption logs found for ${scope.scope}`
      )
    }

    return new StepResponse(logs)
  }
)

/**
 * Propagate unit_cost from committed consumption logs to raw materials.
 * For each inventory item consumed, look up the linked raw material and
 * update its unit_cost. This ensures the estimate workflow can pick up
 * partner-provided costs when calculating design estimates.
 *
 * Partners don't maintain stock levels in the system — they only report
 * consumption. Inventory adjustment is intentionally NOT done here;
 * partner inventory tracking is a future feature.
 */
const propagateCostsStep = createStep(
  "commit-consumption-propagate-costs",
  async (input: { logs: any[] }, { container }) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
    const rawMaterialService = container.resolve(RAW_MATERIAL_MODULE) as any

    // Track old values for compensation
    const oldValues: Array<{
      raw_material_id: string
      old_unit_cost: number | null
    }> = []

    // Per material, the latest-USED log sets the cost — and only if no log
    // already committed was used later still (#1620). A log entered today for
    // cloth cut in July must not write July's price over the current one.
    const service: ConsumptionLogService = container.resolve(CONSUMPTION_LOG_MODULE)
    const itemIds = [
      ...new Set(
        input.logs.map((l: any) => l.inventory_item_id).filter(Boolean)
      ),
    ] as string[]
    const batchIds = new Set(input.logs.map((l: any) => l.id))
    let earlier: any[] = []
    if (itemIds.length) {
      const [rows] = await service.listAndCountConsumptionLogs(
        { inventory_item_id: itemIds, is_committed: true },
        { take: null, select: ["id", "inventory_item_id", "unit_cost", "consumed_at"] }
      )
      earlier = (rows as any[]).filter((r) => !batchIds.has(r.id))
    }
    const latestByItem = pickCostSetters(input.logs, earlier) as Map<string, any>

    for (const [inventoryItemId, log] of latestByItem) {
      const unitCost = Number(log.unit_cost)

      // Resolve raw material ID: from the log directly, or via inventory-raw material link
      let rawMaterialId = log.raw_material_id
      if (!rawMaterialId) {
        try {
          const { data: rmLinks } = await query.graph({
            entity: "inventory_item_raw_materials",
            filters: { inventory_item_id: inventoryItemId },
            fields: ["raw_materials.id"],
          })
          rawMaterialId = rmLinks?.[0]?.raw_materials?.id
        } catch {
          // Link may not exist
        }
      }

      if (!rawMaterialId) continue

      // Update raw material unit_cost
      try {
        const rm = await rawMaterialService.retrieveRawMaterial(rawMaterialId)
        const oldCost = rm.unit_cost != null ? Number(rm.unit_cost) : null

        await rawMaterialService.updateRawMaterials({
          id: rawMaterialId,
          unit_cost: unitCost,
        })

        oldValues.push({
          raw_material_id: rawMaterialId,
          old_unit_cost: oldCost,
        })
      } catch (e: any) {
        console.warn(`[propagate-costs] Failed to update raw material ${rawMaterialId}:`, e?.message)
      }
    }

    return new StepResponse(oldValues, oldValues)
  },
  async (oldValues, { container }) => {
    if (!oldValues?.length) return
    const rawMaterialService = container.resolve(RAW_MATERIAL_MODULE) as any

    for (const entry of oldValues) {
      try {
        await rawMaterialService.updateRawMaterials({
          id: entry.raw_material_id,
          unit_cost: entry.old_unit_cost,
        })
      } catch {}
    }
  }
)

const markLogsCommittedStep = createStep(
  "commit-consumption-mark-committed",
  async (input: { log_ids: string[] }, { container }) => {
    const service: ConsumptionLogService = container.resolve(CONSUMPTION_LOG_MODULE)

    const updated = await Promise.all(
      input.log_ids.map((id) =>
        service.updateConsumptionLogs({
          id,
          is_committed: true,
          metadata: {
            committed_at: new Date().toISOString(),
          },
        })
      )
    )

    return new StepResponse(updated, input.log_ids)
  },
  async (logIds, { container }) => {
    if (!logIds?.length) return
    const service: ConsumptionLogService = container.resolve(CONSUMPTION_LOG_MODULE)
    await Promise.all(
      logIds.map((id) =>
        service.updateConsumptionLogs({
          id,
          is_committed: false,
        })
      )
    )
  }
)

export const commitConsumptionWorkflow = createWorkflow(
  {
    name: "commit-consumption",
    store: true,
  },
  (input: CommitConsumptionInput) => {
    const logs = fetchUncommittedLogsStep(input)

    const logIds = transform({ logs }, ({ logs }) =>
      logs.map((l: any) => l.id)
    ) as unknown as string[]

    const committed = markLogsCommittedStep({ log_ids: logIds })

    const costUpdates = propagateCostsStep({ logs })

    emitEventStep({
      eventName: CONSUMPTION_COMMITTED_EVENT,
      data: transform({ logIds }, ({ logIds }) => ({ log_ids: logIds })),
    })

    return new WorkflowResponse({
      committed_count: transform({ logIds }, ({ logIds }) => logIds.length),
      cost_updates: costUpdates,
      logs: committed,
    })
  }
)
