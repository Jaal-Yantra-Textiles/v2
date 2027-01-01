/**
 * @route GET  /partners/purchases/:id/drop: where this purchase goes, and what can be picked
 * @route POST /partners/purchases/:id/drop: choose or change the place
 * @scope partner (the buyer)
 *
 * The place can be one of the buyer's own warehouses, a maker on any stage of
 * the design the fabric is for, or "later". Only ids are taken: every address
 * is looked up on the server. Allowed until the supplier's first ship action;
 * after that it is refused in plain words.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readDropOptions } from "../../../../../lib/purchase-drop"
import { setPurchaseDropWorkflow } from "../../../../../workflows/inventory_orders/set-purchase-drop"
import { getPartnerFromAuthContext } from "../../../helpers"
import { getPartnerPurchase } from "../../lib/read-purchases"
import type { PartnerSetPurchaseDropReq } from "../../validators"

async function caller(req: AuthenticatedMedusaRequest) {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  return partner
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await caller(req)
  res.json(await readDropOptions(req.scope, partner.id, req.params.id))
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerSetPurchaseDropReq>, res: MedusaResponse) => {
  const partner = await caller(req)
  const body = req.validatedBody
  await setPurchaseDropWorkflow(req.scope).run({
    input: {
      order_id: req.params.id,
      producer_id: partner.id,
      to: body.to,
      warehouse_id: body.warehouse_id ?? null,
      maker_partner_id: body.maker_partner_id ?? null,
      run_id: body.run_id ?? null,
      design_id: body.design_id ?? null,
    },
  })
  const purchase = await getPartnerPurchase(req.scope, partner.id, req.params.id)
  res.json({ purchase, ...(await readDropOptions(req.scope, partner.id, req.params.id)) })
}
