import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules, MedusaError } from "@medusajs/framework/utils"
import { createReservationsWorkflow } from "@medusajs/medusa/core-flows"

import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../helpers"
import { applyReservationListFilters } from "./list-filters"
import { assertPartnerCanReserveAt, partnerReservableLocationIds } from "./reservation-scope"

/**
 * GET /partners/reservations
 *
 * List reservation items scoped to the partner's stock locations.
 * Accepts: q, limit, offset, inventory_item_id[], line_item_id[]
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Partner authentication required"
    )
  }

  // Same location set create/update use: the store's locations + the
  // partner's home warehouse. None → nothing to list (fail closed).
  const partnerLocationIds = [
    ...(await partnerReservableLocationIds(req.auth_context, req.scope)),
  ]

  if (!partnerLocationIds.length) {
    return res.json({ reservations: [], count: 0, limit: 20, offset: 0 })
  }

  // Parse query params
  const limit = Number(req.query.limit) || 20
  const offset = Number(req.query.offset) || 0
  const q = typeof req.query.q === "string" ? req.query.q : undefined

  // Build filters — scope to partner's locations
  const filters: Record<string, any> = {
    location_id: partnerLocationIds,
  }

  // Optional: filter by inventory_item_id
  const inventoryItemId = req.query.inventory_item_id
  if (inventoryItemId) {
    filters.inventory_item_id = Array.isArray(inventoryItemId)
      ? inventoryItemId
      : [inventoryItemId]
  }

  // Optional: what is held for these order lines (the order page asks this).
  const lineItemId = req.query.line_item_id
  if (lineItemId) {
    filters.line_item_id = Array.isArray(lineItemId) ? lineItemId : [lineItemId]
  }

  // Fetch the FULL partner-scoped set, then apply `q` + pagination in-app.
  // The inventory service exposes no free-text index for `q`; paginating in
  // the service would slice BEFORE the q filter (wrong page + per-page count).
  // See #484.
  const inventoryService = req.scope.resolve(Modules.INVENTORY) as any
  const allReservations = await inventoryService.listReservationItems(filters)

  const { items: reservations, count } = applyReservationListFilters(
    allReservations || [],
    { q, offset, limit }
  )

  res.json({
    reservations,
    count,
    limit,
    offset,
  })
}

/**
 * POST /partners/reservations
 *
 * Create a reservation item scoped to the partner's stock locations.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Partner authentication required"
    )
  }

  const body = req.body as {
    inventory_item_id: string
    location_id: string
    quantity: number
    line_item_id?: string | null
    description?: string | null
    metadata?: Record<string, unknown> | null
  }

  if (!body.inventory_item_id || !body.location_id || body.quantity == null) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "inventory_item_id, location_id, and quantity are required"
    )
  }
  if (!(body.quantity > 0)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "quantity must be more than 0")
  }
  if (body.line_item_id) await assertLineIsPartners(req, body.line_item_id)

  // Fail closed: the location must be one of this partner's (store locations
  // or home warehouse) and the item must be stocked there. Previously a
  // partner with no store/channel skipped the check entirely.
  const allowed = await partnerReservableLocationIds(req.auth_context, req.scope)
  await assertPartnerCanReserveAt(req.scope, {
    allowed,
    locationId: body.location_id,
    inventoryItemId: body.inventory_item_id,
  })

  const { result } = await createReservationsWorkflow(req.scope).run({
    input: {
      reservations: [
        {
          inventory_item_id: body.inventory_item_id,
          location_id: body.location_id,
          quantity: body.quantity,
          line_item_id: body.line_item_id ?? undefined,
          description: body.description ?? undefined,
          metadata: body.metadata ?? undefined,
        },
      ],
    },
  })

  res.status(201).json({ reservation: result[0] })
}

/** Stock may be held for a line only when that line is on one of the partner's own shop orders. */
async function assertLineIsPartners(req: AuthenticatedMedusaRequest, lineItemId: string): Promise<void> {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_item",
    fields: ["order_id"],
    filters: { item_id: lineItemId } as any,
  })
  const orderId = (data?.[0] as any)?.order_id
  if (!orderId) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order not found")
  await validatePartnerOrderOwnership(req.auth_context, orderId, req.scope)
  await assertNotWorkOrder(orderId, req.scope)
}
