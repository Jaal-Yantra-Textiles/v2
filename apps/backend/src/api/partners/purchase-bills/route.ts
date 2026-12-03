/**
 * @route POST /partners/purchase-bills — put purchases on one bill and get the payment link (#2732 S1b)
 * @scope partner
 *
 * The same purchases asked again return the same bill and, while it is open,
 * the same link. Once PayU confirms the payment, every purchase on the bill is
 * sent to its supplier.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { createPurchaseBillWorkflow } from "../../../workflows/inventory_orders/purchase-bill"
import { getPartnerFromAuthContext } from "../helpers"
import { readPurchaseBill } from "./lib/read-bill"
import { PartnerCreatePurchaseBillReq } from "./validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCreatePurchaseBillReq>,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const body = req.validatedBody
  const { result } = await createPurchaseBillWorkflow(req.scope).run({
    input: {
      buyer_partner_id: partner.id,
      purchase_ids: body.purchase_ids,
      payment_mode: body.payment_mode,
      deposit_pct: body.deposit_pct,
    },
  })
  const bill = await readPurchaseBill(req.scope, partner.id, result.bill_id)
  res.status(201).json({ bill })
}
