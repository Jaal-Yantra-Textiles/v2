/**
 * @route GET /partners/inventory/adjustments?inventory_item_id=&location_id=&reason=
 * @scope partner — your own adjustments only.
 *
 * The history of stock changes made through `.../adjust`. Changes made by
 * orders, production runs or JYT staff are not in it.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PARTNER_INVENTORY_MODULE } from "../../../../modules/partner_inventory"
import { pageFrom, requireInventoryPartner } from "../../../../lib/partner-inventory-scope"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await requireInventoryPartner(req)
  const qv = (req.query ?? {}) as Record<string, any>
  const { limit, offset } = pageFrom(qv)
  const filters: Record<string, any> = { partner_id: partner.id }
  for (const k of ["inventory_item_id", "location_id", "reason"]) {
    if (typeof qv[k] === "string" && qv[k]) filters[k] = qv[k]
  }
  filters.partner_id = partner.id // applied last: nothing in the query widens it
  const svc: any = req.scope.resolve(PARTNER_INVENTORY_MODULE)
  const [adjustments, count] = await svc.listAndCountInventoryAdjustments(filters, {
    skip: offset,
    take: limit,
    order: { created_at: "DESC" },
  })
  res.json({ adjustments, count, offset, limit })
}
