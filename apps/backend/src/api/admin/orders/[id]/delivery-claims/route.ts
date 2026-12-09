import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { claimWindow, CLAIM_ORDER_FIELDS } from "../../../../../lib/delivery-claim"
import { readMadeToOrderTerms } from "../../../../../lib/made-to-order-terms"
import { ORDER_APPROVAL_MODULE } from "../../../../../modules/order-approval"

/**
 * #2732 — GET /admin/orders/:id/delivery-claims: the buyer's damage /
 * mismatch reports, the claim window, and the made-to-order tick.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [...CLAIM_ORDER_FIELDS, "metadata"],
    filters: { id: req.params.id },
  })
  const order = data?.[0]
  const claims = await (req.scope.resolve(ORDER_APPROVAL_MODULE) as any).listClaimsForOrder(req.params.id)
  res.json({
    delivery_claims: claims,
    window: order ? claimWindow(order, new Date()) : null,
    made_to_order_terms: order ? readMadeToOrderTerms(order.metadata) : null,
  })
}
