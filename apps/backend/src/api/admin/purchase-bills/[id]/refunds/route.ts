/**
 * @route POST /admin/purchase-bills/:id/refunds — record money already sent back to a producer (#2732 S1c-b)
 * @scope admin
 *
 * Records only — the money is sent outside (PayU refund, bank, UPI). Refused
 * above what is due back.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { recordBillRefundWorkflow } from "../../../../../workflows/inventory_orders/producer-purchase-remedy"
import { readPurchaseBill } from "../../../../partners/purchase-bills/lib/read-bill"
import { RecordBillRefundReq } from "./validators"

export const POST = async (req: AuthenticatedMedusaRequest<RecordBillRefundReq>, res: MedusaResponse) => {
  const body = req.validatedBody
  const { result } = await recordBillRefundWorkflow(req.scope).run({
    input: {
      bill_id: req.params.id,
      amount: body.amount,
      method: body.method,
      reference: body.reference ?? null,
      notes: body.notes ?? null,
      created_by: req.auth_context?.actor_id ?? null,
    },
  })
  res.status(201).json({ refund_id: result.refund_id, bill: await readPurchaseBill(req.scope, null, req.params.id) })
}
