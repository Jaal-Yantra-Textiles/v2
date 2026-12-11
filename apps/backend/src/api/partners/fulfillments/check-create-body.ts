import { MedusaError } from "@medusajs/framework/utils"

/**
 * PURE: decides whether a partner may create a standalone fulfillment from
 * this body, given the stock locations the partner's store owns.
 *
 * 🔴 2026-12-11 audit: the route passed the raw body to
 * `createFulfillmentWorkflow` with no ownership check, so any partner could
 * create fulfillments from any location (ours or another partner's). Now:
 *   - `order_id` is required (the caller checks ownership + not-a-work-order);
 *   - `location_id` is required by the workflow, and must be one of the
 *     partner store's own locations.
 * Both failures answer NOT_FOUND / INVALID_DATA, never naming the other owner.
 */
export const checkPartnerFulfillmentBody = (
  body: unknown,
  ownedLocationIds: Set<string>
): { orderId: string; locationId: string } => {
  const raw = (body ?? {}) as Record<string, unknown>
  const orderId = typeof raw.order_id === "string" ? raw.order_id.trim() : ""
  if (!orderId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "order_id is required")
  }
  const locationId = typeof raw.location_id === "string" ? raw.location_id : ""
  if (!locationId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "location_id is required")
  }
  if (!ownedLocationIds.has(locationId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Stock location not found for this store")
  }
  return { orderId, locationId }
}
