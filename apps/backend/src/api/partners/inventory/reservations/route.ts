/**
 * @route GET  /partners/inventory/reservations — reservations at your locations
 * @route POST /partners/inventory/reservations — reserve stock at one of your locations
 * @scope partner — see lib/partner-inventory-scope.ts. Same shapes as
 *   Medusa's `/admin/reservations`.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createReservationsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertNotJytHeld,
  assertOwnsLocation,
  pageFrom,
  requireInventoryPartner,
  retrieveScopedItem,
  scopedLocationFilter,
} from "../../../../lib/partner-inventory-scope"
import { PartnerReservationCreate } from "../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const qv = (req.query ?? {}) as Record<string, any>
  const { limit, offset, order } = pageFrom(qv)
  const filters: Record<string, any> = {}
  for (const k of ["inventory_item_id", "line_item_id"]) {
    if (typeof qv[k] === "string" && qv[k]) filters[k] = qv[k]
  }
  const locations = scopedLocationFilter(scope, qv.location_id)
  if (locations) {
    if (!locations.length) return res.json({ reservations: [], count: 0, offset, limit })
    filters.location_id = locations // applied last
  }
  const inv: any = req.scope.resolve(Modules.INVENTORY)
  const [reservations, count] = await inv.listAndCountReservationItems(filters, { skip: offset, take: limit, order })
  res.json({ reservations, count, offset, limit })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { scope } = await requireInventoryPartner(req)
  const body = PartnerReservationCreate.parse(req.validatedBody ?? req.body)
  assertOwnsLocation(scope, body.location_id)
  const s = await retrieveScopedItem(req.scope, scope, body.inventory_item_id)
  if (!s.levels.some((l) => l.location_id === body.location_id)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This item isn't stocked at that location.")
  }
  await assertNotJytHeld(req.scope, scope, s.item.id, [body.location_id])
  const { result } = await createReservationsWorkflow(req.scope).run({ input: { reservations: [body as any] } })
  res.status(201).json({ reservation: (result as any[])[0] })
}
