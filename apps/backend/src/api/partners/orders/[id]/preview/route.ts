import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { validatePartnerOrderOwnership } from "../../../helpers"

/**
 * GET /partners/orders/:id/preview: the order as it will be once its open
 * change is confirmed, exactly as admin answers it.
 *
 * It used to return the stored order, with no `order_change` and no per-line
 * `actions`. The portal's edit screens read both, so an open edit never showed
 * there and could not be confirmed.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  const orders: any = req.scope.resolve(Modules.ORDER)
  res.status(200).json({ order: await orders.previewOrderChange(req.params.id) })
}
