import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

/**
 * Standalone fulfillment create — RETIRED (2026-12-11, #2854).
 *
 * `createFulfillmentWorkflow` makes a fulfillment that is NOT linked to its
 * order (no order ↔ fulfillment link), so the cancel / shipment routes —
 * which prove ownership through that link — 404 on it afterwards. No
 * partner-ui screen used it. Fulfillments are created from the order:
 * `POST /partners/orders/:id/fulfillments` (ownership + work-order checks,
 * linked to the order).
 */
export const POST = async (
  _req: AuthenticatedMedusaRequest,
  _res: MedusaResponse
) => {
  throw new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    "Create fulfillments from the order: POST /partners/orders/:id/fulfillments"
  )
}
