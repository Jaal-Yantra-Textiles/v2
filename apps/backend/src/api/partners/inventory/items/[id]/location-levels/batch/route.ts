/**
 * @route POST /partners/inventory/items/:id/location-levels/batch
 *   { create?: [...], update?: [{ location_id, stocked_quantity?, incoming_quantity? }], delete?: [location_id], force? }
 * @scope partner — every location named must be yours; JYT-held stock is refused;
 *   your last level can't be deleted (delete the item instead).
 *
 * Medusa's `batchInventoryItemLevelsWorkflow`, addressed by location rather than
 * level id so a caller never needs ids they could not list.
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
import { PartnerLocationLevelsBatch } from "../../../../validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const body = PartnerLocationLevelsBatch.parse(req.validatedBody ?? req.body)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  const create = body.create ?? []
  const update = body.update ?? []
  const del = body.delete ?? []
  const touched = [...create.map((c) => c.location_id), ...update.map((u) => u.location_id), ...del]
  for (const loc of touched) assertOwnsLocation(scope, loc)
  await assertNotJytHeld(req.scope, scope, s.item.id, [...update.map((u) => u.location_id), ...del])

  const byLoc = new Map(s.levels.map((l) => [l.location_id, l]))
  for (const c of create) {
    if (byLoc.has(c.location_id)) throw new MedusaError(MedusaError.Types.DUPLICATE_ERROR, `Already stocked at ${c.location_id}.`)
  }
  const updates = update.map((u) => {
    const lvl = byLoc.get(u.location_id)
    if (!lvl) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Not stocked at ${u.location_id}.`)
    return { id: lvl.id, inventory_item_id: s.item.id, location_id: u.location_id, stocked_quantity: u.stocked_quantity, incoming_quantity: u.incoming_quantity }
  })
  const deletes = del.map((loc) => {
    const lvl = byLoc.get(loc)
    if (!lvl) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Not stocked at ${loc}.`)
    return lvl.id as string
  })
  const remaining = s.ownLevels.length + create.length - deletes.length
  if (!scope.open && remaining < 1) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "That would remove the item from all your locations. Delete the item instead.")
  }
  const { result } = await batchInventoryItemLevelsWorkflow(req.scope).run({
    input: {
      create: create.map((c) => ({ inventory_item_id: s.item.id, ...c })),
      update: updates as any,
      delete: deletes,
      force: body.force,
    },
  })
  res.json(result)
}
