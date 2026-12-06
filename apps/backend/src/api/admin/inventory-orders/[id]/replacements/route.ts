/**
 * @route POST /admin/inventory-orders/:id/replacements — re-buy a producer's purchase that failed our quality check from another supplier (#2732 S1c-b)
 * @scope admin
 *
 * Same bill, same money, no new payment: the replacement is sent to its
 * supplier at once. At most two replacements; after that the money goes back.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { replaceProducerPurchaseWorkflow } from "../../../../../workflows/inventory_orders/producer-purchase-remedy"
import { ReplaceProducerPurchaseReq } from "./validators"

export const POST = async (req: AuthenticatedMedusaRequest<ReplaceProducerPurchaseReq>, res: MedusaResponse) => {
  const body = req.validatedBody
  const { result } = await replaceProducerPurchaseWorkflow(req.scope).run({
    input: {
      inventory_order_id: req.params.id,
      supplier_partner_id: body.supplier_partner_id,
      order_lines: body.order_lines,
      expected_delivery_date: body.expected_delivery_date,
      notes: body.notes,
      decided_by: req.auth_context?.actor_id ?? null,
    },
  })
  res.status(201).json({ replacement: result })
}
