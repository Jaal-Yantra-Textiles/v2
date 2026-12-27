/**
 * @route GET  /partners/inventory/items/:id/location-levels — the item's levels at your locations
 * @route POST /partners/inventory/items/:id/location-levels — stock it at another of your locations
 * @scope partner — see lib/partner-inventory-scope.ts
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { batchInventoryItemLevelsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertOwnsLocation,
  requireInventoryPartner,
  retrieveScopedItem,
} from "../../../../../../lib/partner-inventory-scope"
import { PartnerLocationLevelCreate } from "../../../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  res.json({ inventory_levels: s.ownLevels, count: s.ownLevels.length, offset: 0, limit: s.ownLevels.length })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const body = PartnerLocationLevelCreate.parse(req.validatedBody ?? req.body)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  assertOwnsLocation(scope, body.location_id)
  if (s.levels.some((l) => l.location_id === body.location_id)) {
    throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, "This item is already stocked at that location.")
  }
  const { result } = await batchInventoryItemLevelsWorkflow(req.scope).run({
    input: { create: [{ inventory_item_id: s.item.id, ...body }], update: [], delete: [] },
  })
  res.status(201).json({ inventory_level: (result as any).created?.[0] ?? null })
}
