/**
 * @route GET    /partners/inventory/items/:id
 * @route POST   /partners/inventory/items/:id — update title, SKU, dimensions…
 * @route DELETE /partners/inventory/items/:id
 * @scope partner — see lib/partner-inventory-scope.ts. Editing or deleting
 *   needs the item to be yours alone (every level at your locations), not the
 *   stock of a product that is someone else's, and none of it JYT-held.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deleteInventoryItemWorkflow, updateInventoryItemsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertExclusive,
  assertItemNotBehindForeignProduct,
  assertNotJytHeld,
  presentItem,
  requireInventoryPartner,
  retrieveScopedItem,
} from "../../../../../lib/partner-inventory-scope"
import { PartnerInventoryItemUpdate } from "../../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  res.json({ inventory_item: presentItem(s.item, s.ownLevels) })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, scope } = await requireInventoryPartner(req)
  const body = PartnerInventoryItemUpdate.parse(req.validatedBody ?? req.body)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  assertExclusive(s)
  await assertItemNotBehindForeignProduct(req.scope, scope, partner.id, s.item.id)
  await assertNotJytHeld(req.scope, scope, s.item.id, s.ownLevels.map((l) => l.location_id))
  const { result } = await updateInventoryItemsWorkflow(req.scope).run({
    input: { updates: [{ id: s.item.id, ...(body as any) }] },
  })
  res.json({ inventory_item: presentItem((result as any[])[0], s.ownLevels) })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, scope } = await requireInventoryPartner(req)
  const s = await retrieveScopedItem(req.scope, scope, req.params.id)
  assertExclusive(s)
  await assertItemNotBehindForeignProduct(req.scope, scope, partner.id, s.item.id)
  await assertNotJytHeld(req.scope, scope, s.item.id, s.ownLevels.map((l) => l.location_id))
  await deleteInventoryItemWorkflow(req.scope).run({ input: [s.item.id] })
  res.json({ id: s.item.id, object: "inventory_item", deleted: true })
}
