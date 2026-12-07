/**
 * @route POST /partners/purchase-bills/:id/pay — the link for what is due now (#2732 S1b)
 * @scope partner
 *
 * After a deposit this is the balance. Returns the open link again while it is
 * still the right amount; refuses a bill that is already paid.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { payPurchaseBillWorkflow } from "../../../../../workflows/inventory_orders/purchase-bill"
import { getPartnerFromAuthContext } from "../../../helpers"
import { readPurchaseBill } from "../../lib/read-bill"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  await payPurchaseBillWorkflow(req.scope).run({
    input: { bill_id: req.params.id, buyer_partner_id: partner.id },
  })
  const bill = await readPurchaseBill(req.scope, partner.id, req.params.id)
  res.json({ bill })
}
