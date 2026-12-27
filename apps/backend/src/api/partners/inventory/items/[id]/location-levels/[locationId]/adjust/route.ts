/**
 * @route POST /partners/inventory/items/:id/location-levels/:locationId/adjust
 *   { adjustment: +5 | -3, reason: count|damaged|lost|found|returned|received|used|other, note? }
 * @scope partner — your location only; JYT-held stock refused.
 *
 * Changes stock by an amount and logs why (adjustPartnerInventoryLevelWorkflow:
 * the level and the log row move together). Never below 0, never below what is
 * reserved. History: GET /partners/inventory/adjustments.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  assertNotJytHeld,
  assertOwnsLocation,
  requireInventoryPartner,
  retrieveScopedItem,
} from "../../../../../../../../lib/partner-inventory-scope"
import { adjustPartnerInventoryLevelWorkflow } from "../../../../../../../../workflows/inventory/adjust-partner-inventory-level"
import { PartnerLevelAdjust } from "../../../../../validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = PartnerLevelAdjust.parse(req.validatedBody ?? req.body)
  const { partner, scope } = await requireInventoryPartner(req)
  assertOwnsLocation(scope, req.params.locationId)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  if (!s.levels.some((l) => l.location_id === req.params.locationId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Inventory level not found")
  }
  await assertNotJytHeld(req.scope, scope, s.item.id, [req.params.locationId])
  const { result } = await adjustPartnerInventoryLevelWorkflow(req.scope).run({
    input: {
      partner_id: partner.id,
      inventory_item_id: s.item.id,
      location_id: req.params.locationId,
      delta: body.adjustment,
      reason: body.reason,
      note: body.note ?? null,
      created_by: (req.auth_context as any)?.actor_id ?? null,
    },
  })
  res.json({ adjustment: result.adjustment, inventory_level: (result.level as any[])?.[0] ?? null })
}
