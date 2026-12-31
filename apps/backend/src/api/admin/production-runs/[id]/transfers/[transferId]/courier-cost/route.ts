/**
 * @route POST /admin/production-runs/:id/transfers/:transferId/courier-cost — what the courier charged for this parcel
 *
 * Body: { amount (rupees), notes? }. Goes on the producer's bill at that cost
 * when their job was accepted on those terms; otherwise 400 with the reason.
 * Stating it again replaces the figure.
 * Success: 200 -> { courier: { bill_id, transfer_id, actual, billed, bill_total } }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { setCourierCost } from "../../../../../../../lib/courier-charge"
import { FULLFILLED_ORDERS_MODULE } from "../../../../../../../modules/fullfilled_orders"
import type { CourierCostReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<CourierCostReq>, res: MedusaResponse) => {
  const { id, transferId } = req.params
  const [parcel] = await (req.scope.resolve(FULLFILLED_ORDERS_MODULE) as any).listGoodsTransfers({ id: transferId, production_run_id: id }, { take: 1 })
  if (!parcel) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Parcel not found on this run")
  const courier = await setCourierCost(req.scope, {
    transfer_id: transferId,
    amount: req.validatedBody.amount,
    notes: req.validatedBody.notes ?? null,
    by: req.auth_context?.actor_id ?? null,
  })
  res.json({ courier })
}
