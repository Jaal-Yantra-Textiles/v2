/**
 * POST /partners/production/tracking/:referenceId/order — tie a production
 * job to a buyer order on this store (`{ order_id }`, or null to untie). The
 * buyer then gets the store's "in production" email when the maker starts.
 */
import { MedusaError } from "@medusajs/framework/utils"
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { assertStoreProducer, linkJobToOrder } from "../../../../../../lib/jyt-production-link"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  assertStoreProducer(req.auth_context?.actor_id)
  const orderId = (req.body as any)?.order_id
  if (orderId !== null && (typeof orderId !== "string" || !orderId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "order_id must be an order id or null")
  }
  res.json({ job: await linkJobToOrder(req.scope, req.params.referenceId, orderId) })
}
