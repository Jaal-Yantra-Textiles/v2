import { MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { adjustInventoryLevelsStep } from "@medusajs/medusa/core-flows"

import { PARTNER_INVENTORY_MODULE } from "../../modules/partner_inventory"

/**
 * A partner changes their stock by a signed amount, with a reason
 * (#3062 slice 6). Two records move together: the inventory level (Medusa's own
 * `adjustInventoryLevelsStep`, which adds in the database and undoes itself)
 * and one row in the adjustment log. If the log write fails, the level change
 * is reversed, so the history never misses a change the API made.
 *
 * Scoping (whose location, whose item, JYT-held stock) is the route's job and
 * is checked before this runs.
 */
export type AdjustPartnerInventoryLevelInput = {
  partner_id: string
  inventory_item_id: string
  location_id: string
  delta: number
  reason: "count" | "damaged" | "lost" | "found" | "returned" | "received" | "used" | "other"
  note?: string | null
  created_by?: string | null
}

const readLevelStep = createStep(
  "partner-inventory-read-level",
  async (input: { inventory_item_id: string; location_id: string; delta: number }, { container }) => {
    const inv: any = container.resolve(Modules.INVENTORY)
    const [level] = await inv.listInventoryLevels(
      { inventory_item_id: input.inventory_item_id, location_id: input.location_id },
      { take: 1 }
    )
    if (!level) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "This item has no stock level at that location yet. Add the location first.")
    }
    const before = Number(level.stocked_quantity) || 0
    const reserved = Number(level.reserved_quantity) || 0
    const after = before + input.delta
    if (after < 0) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `That would leave ${after} in stock. There are only ${before}.`)
    }
    if (after < reserved) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${reserved} of these are reserved for orders, so stock can't go below ${reserved}.`
      )
    }
    return new StepResponse({ before, after })
  }
)

const logAdjustmentStep = createStep(
  "partner-inventory-log-adjustment",
  async (input: AdjustPartnerInventoryLevelInput & { before: number; after: number }, { container }) => {
    const svc: any = container.resolve(PARTNER_INVENTORY_MODULE)
    const row = await svc.createInventoryAdjustments({
      partner_id: input.partner_id,
      inventory_item_id: input.inventory_item_id,
      location_id: input.location_id,
      delta: input.delta,
      stocked_before: input.before,
      stocked_after: input.after,
      reason: input.reason,
      note: input.note ?? null,
      created_by: input.created_by ?? null,
    })
    return new StepResponse(row, row.id)
  },
  async (id, { container }) => {
    if (!id) return
    const svc: any = container.resolve(PARTNER_INVENTORY_MODULE)
    await svc.deleteInventoryAdjustments([id])
  }
)

export const adjustPartnerInventoryLevelWorkflow = createWorkflow(
  "adjust-partner-inventory-level",
  (input: AdjustPartnerInventoryLevelInput) => {
    const read = readLevelStep(input)
    const adjustInput = transform({ input }, ({ input }) => [
      { inventory_item_id: input.inventory_item_id, location_id: input.location_id, adjustment: input.delta },
    ])
    const levels = adjustInventoryLevelsStep(adjustInput)
    const logInput = transform({ input, read }, ({ input, read }) => ({ ...input, before: read.before, after: read.after }))
    const adjustment = logAdjustmentStep(logInput)
    return new WorkflowResponse({ adjustment, level: levels })
  }
)
