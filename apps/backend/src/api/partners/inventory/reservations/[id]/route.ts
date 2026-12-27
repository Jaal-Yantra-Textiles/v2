/**
 * @route GET    /partners/inventory/reservations/:id
 * @route POST   /partners/inventory/reservations/:id — quantity, location, description
 * @route DELETE /partners/inventory/reservations/:id
 * @scope partner — reservations at your locations only. One that holds JYT
 *   fabric or stock set aside for you is read-only here.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { deleteReservationsWorkflow, updateReservationsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertOwnsLocation,
  jytHeldStock,
  notFound,
  ownsLocation,
  requireInventoryPartner,
} from "../../../../../lib/partner-inventory-scope"
import { PartnerReservationUpdate } from "../../validators"

async function scopedReservation(req: AuthenticatedMedusaRequest, forWrite: boolean) {
  const { scope } = await requireInventoryPartner(req)
  const inv: any = req.scope.resolve(Modules.INVENTORY)
  const reservation = await inv.retrieveReservationItem(req.params.id).catch(() => null)
  if (!reservation || !ownsLocation(scope, reservation.location_id)) throw notFound("Reservation")
  if (forWrite) {
    const held = await jytHeldStock(req.scope, scope, {
      inventory_item_id: reservation.inventory_item_id,
      location_id: reservation.location_id,
    })
    if (held.reservationIds.has(reservation.id)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This reservation holds JYT fabric or stock set aside for you. It changes through the material flow, not by hand."
      )
    }
  }
  return { scope, reservation }
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { reservation } = await scopedReservation(req, false)
  res.json({ reservation })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = PartnerReservationUpdate.parse(req.validatedBody ?? req.body)
  const { scope, reservation } = await scopedReservation(req, true)
  if (body.location_id) assertOwnsLocation(scope, body.location_id)
  const { result } = await updateReservationsWorkflow(req.scope).run({
    input: { updates: [{ id: reservation.id, ...(body as any) }] },
  })
  res.json({ reservation: (result as any[])[0] })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { reservation } = await scopedReservation(req, true)
  await deleteReservationsWorkflow(req.scope).run({ input: { ids: [reservation.id] } })
  res.json({ id: reservation.id, object: "reservation", deleted: true })
}
