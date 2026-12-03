/**
 * @route POST /admin/inventory-orders/:id/return-to-producer — don't replace a failed producer purchase; credit its money back on the bill (#2732 S1c-b)
 * @scope admin
 *
 * Books a credit only. The money itself is sent by a person and recorded with
 * POST /admin/purchase-bills/:id/refunds.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { returnPurchaseMoneyWorkflow } from "../../../../../workflows/inventory_orders/producer-purchase-remedy"
import { readPurchaseBill } from "../../../../partners/purchase-bills/lib/read-bill"
import { ReturnPurchaseMoneyReq } from "./validators"

export const POST = async (req: AuthenticatedMedusaRequest<ReturnPurchaseMoneyReq>, res: MedusaResponse) => {
  const { result } = await returnPurchaseMoneyWorkflow(req.scope).run({
    input: {
      inventory_order_id: req.params.id,
      notes: req.validatedBody.notes,
      decided_by: req.auth_context?.actor_id ?? null,
    },
  })
  res.status(201).json({ credit: result, bill: await readPurchaseBill(req.scope, null, result.bill_id) })
}
