import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules, MedusaError } from "@medusajs/framework/utils"
import {
  assertPartnerCanReserveAt,
  mergedReservationLocation,
  partnerReservableLocationIds,
} from "../reservation-scope"

/**
 * Verify reservation belongs to a partner's stock locations.
 */
async function verifyReservationOwnership(
  partnerId: string,
  reservationId: string,
  scope: any
): Promise<any> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as any
  const inventoryService = scope.resolve(Modules.INVENTORY) as any

  const reservation = await inventoryService.retrieveReservationItem(reservationId)
  if (!reservation) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Reservation not found")
  }

  // Check location belongs to partner
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["stores.default_sales_channel_id"],
    filters: { id: partnerId },
  })

  const salesChannelId = partners?.[0]?.stores?.[0]?.default_sales_channel_id
  if (!salesChannelId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Reservation not found")
  }

  const { data: channels } = await query.graph({
    entity: "sales_channels",
    fields: ["stock_locations.id"],
    filters: { id: salesChannelId },
  })

  const partnerLocationIds = (channels?.[0]?.stock_locations || [])
    .map((l: any) => l?.id)
    .filter(Boolean)

  if (!partnerLocationIds.includes(reservation.location_id)) {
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

  const reservation = await verifyReservationOwnership(partnerId, req.params.id, req.scope)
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

  const existing = await verifyReservationOwnership(partnerId, req.params.id, req.scope)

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

  await verifyReservationOwnership(partnerId, req.params.id, req.scope)

  const inventoryService = req.scope.resolve(Modules.INVENTORY) as any
  await inventoryService.deleteReservationItems(req.params.id)

  res.json({ id: req.params.id, object: "reservation", deleted: true })
}
