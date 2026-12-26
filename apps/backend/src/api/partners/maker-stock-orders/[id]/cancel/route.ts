import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { portalCaller } from "../../../../../lib/jyt-balance"
import { containerMakerOrderDeps, stockOrderOf } from "../../../../../lib/jyt-link-maker-orders"
import { cancelMakerOrderWorkflow } from "../../../../../workflows/jyt-link/maker-orders"
import { getPartnerFromAuthContext } from "../../../helpers"

/**
 * POST /partners/maker-stock-orders/:id/cancel — #3062: take a stock order
 * back. Possible until the maker books a label; after that it answers
 * `canceled: false` with the reason. Only ever a STOCK order of the signed-in
 * seller: a buyer's order is cancelled from the order itself.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  const row = await stockOrderOf(containerMakerOrderDeps(req.scope), partner.id, String(req.params.id))
  const { result } = await cancelMakerOrderWorkflow(req.scope).run({
    input: { caller: portalCaller(partner.id), reference_id: row.reference_id },
  })
  res.json({ stock_order: result.orders.find((o: any) => o.id === row.id) ?? result.orders[0], balance: result.deposit })
}
