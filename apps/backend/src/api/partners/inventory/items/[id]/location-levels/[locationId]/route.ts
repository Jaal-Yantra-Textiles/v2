/**
 * @route POST   /partners/inventory/items/:id/location-levels/:locationId — set stocked/incoming
 * @route DELETE /partners/inventory/items/:id/location-levels/:locationId
 * @scope partner — your location only; JYT-held stock refused; not your last level.
 *
 * To change stock by an amount with a reason (and keep a history), use
 * `.../:locationId/adjust` instead.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { batchInventoryItemLevelsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertNotJytHeld,
  assertOwnsLocation,
  requireInventoryPartner,
  retrieveScopedItem,
} from "../../../../../../../lib/partner-inventory-scope"
import { PartnerLocationLevelUpdate } from "../../../../validators"

async function levelFor(req: AuthenticatedMedusaRequest) {
  const { scope } = await requireInventoryPartner(req)
  assertOwnsLocation(scope, req.params.locationId)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  const level = s.levels.find((l) => l.location_id === req.params.locationId)
  if (!level) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Inventory level not found")
  await assertNotJytHeld(req.scope, scope, s.item.id, [req.params.locationId])
  return { scope, s, level }
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = PartnerLocationLevelUpdate.parse(req.validatedBody ?? req.body)
  const { s, level } = await levelFor(req)
  const { result } = await batchInventoryItemLevelsWorkflow(req.scope).run({
    input: {
      create: [],
      update: [{ id: level.id, inventory_item_id: s.item.id, location_id: level.location_id, ...body } as any],
      delete: [],
    },
  })
  res.json({ inventory_level: (result as any).updated?.[0] ?? null })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope, s, level } = await levelFor(req)
  if (!scope.open && s.ownLevels.length <= 1) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This is the item's last location of yours. Delete the item instead.")
  }
  await batchInventoryItemLevelsWorkflow(req.scope).run({ input: { create: [], update: [], delete: [level.id] } })
  res.json({ id: level.id, object: "inventory-level", deleted: true })
}
