import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules, MedusaError } from "@medusajs/framework/utils"
import {
  assertPartnerCanReserveAt,
  mergedReservationLocation,
  partnerReservableLocationIds,
  reservationLocationAllowed,
} from "../reservation-scope"

/**
 * Verify the reservation sits at one of the partner's locations — the same
 * set create/update use (store locations + home warehouse). NOT_FOUND
 * otherwise, and fails closed when the partner has no locations.
 */
async function verifyReservationOwnership(
  authContext: AuthenticatedMedusaRequest["auth_context"],
  reservationId: string,
  scope: any
): Promise<any> {
  const allowed = await partnerReservableLocationIds(authContext, scope)
  if (!allowed.size) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Reservation not found")
  }

  const inventoryService = scope.resolve(Modules.INVENTORY) as any
  const [reservation] = await inventoryService.listReservationItems(
    { id: reservationId },
    { take: 1 }
  )
  if (!reservation || !reservationLocationAllowed(reservation.location_id, allowed)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Reservation not found")
  }

  return reservation
}

/**
 * GET /partners/reservations/:id
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }

  const reservation = await verifyReservationOwnership(req.auth_context, req.params.id, req.scope)
  res.json({ reservation })
}

/**
 * POST /partners/reservations/:id
 * Update a reservation.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }

  const existing = await verifyReservationOwnership(req.auth_context, req.params.id, req.scope)

  const raw = (req.body || {}) as {
    quantity?: number
    location_id?: string
    description?: string
  }
  // Known fields only — the body can't re-point the reservation at another
  // inventory item.
  const body: { quantity?: number; location_id?: string; description?: string } = {}
  if (raw.quantity !== undefined) body.quantity = raw.quantity
  if (raw.location_id !== undefined && raw.location_id !== null) body.location_id = raw.location_id
  if (raw.description !== undefined) body.description = raw.description

  // Moving the reservation: the new location must be the partner's and the
  // item must be stocked there.
  const targetLocation = mergedReservationLocation(existing, body)
  if (targetLocation !== existing.location_id) {
    const allowed = await partnerReservableLocationIds(req.auth_context, req.scope)
    await assertPartnerCanReserveAt(req.scope, {
      allowed,
      locationId: targetLocation,
      inventoryItemId: existing.inventory_item_id,
    })
  }

  const inventoryService = req.scope.resolve(Modules.INVENTORY) as any
  const updated = await inventoryService.updateReservationItems({
    id: req.params.id,
    ...body,
  })

  res.json({ reservation: updated })
}

/**
 * DELETE /partners/reservations/:id
 */
export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }

  await verifyReservationOwnership(req.auth_context, req.params.id, req.scope)

  const inventoryService = req.scope.resolve(Modules.INVENTORY) as any
  await inventoryService.deleteReservationItems(req.params.id)

  res.json({ id: req.params.id, object: "reservation", deleted: true })
}
