import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import type { PartnerOrderCreditLineBody } from "../../../../../lib/store-credit/validators"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../helpers"

/**
 * POST /partners/orders/:id/credit-lines   { amount, reference, reference_id, metadata? }
 *
 * A partner adds a credit line to their own retail order (the balance
 * settlement screen sends `reference: "refund"`). The body is validated
 * (`partnerOrderCreditLineSchema`): only these fields reach the order module,
 * and a line that would look like store credit or a gift card being spent is
 * refused.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerOrderCreditLineBody>,
  res: MedusaResponse
) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)

  const orderService = req.scope.resolve(Modules.ORDER) as any
  const body = req.validatedBody
  const creditLine = await orderService.createOrderCreditLines({
    order_id: req.params.id,
    amount: body.amount,
    reference: body.reference,
    reference_id: body.reference_id,
    metadata: body.metadata ?? null,
  })

  res.json({ order: { id: req.params.id, credit_line: creditLine } })
}
