import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { buyerRequestView } from "../../../../../lib/buying-requests/buyer-view"
import { askOfRequest } from "../../../../../lib/price-asks/buyer"
import { depositByToken } from "../../../../../lib/buying-requests/create"
import { callingShop } from "../../../../../lib/buying-requests/settings"
import { settleOpenAttempts } from "../../../../../lib/payments/order-link-payu"

/**
 * GET /store/b2b/buying-requests/:token — the buyer's own request.
 *
 * While the deposit is open this asks the payment provider, so the page is
 * right even when no webhook reached us. It works after the shop switches
 * requests off: someone who paid must still see what became of it.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const shop = await callingShop(req)
  let found = shop ? await depositByToken(req.scope, shop, req.params.token) : null
  if (!shop || !found) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found")
  if (found.deposit.status === "awaiting_payment") {
    try {
      await settleOpenAttempts(req.scope, found.deposit.payment_collection_id)
      found = (await depositByToken(req.scope, shop, req.params.token)) ?? found
    } catch (e: any) {
      ;(req.scope.resolve(ContainerRegistrationKeys.LOGGER) as any).warn(
        `[buying-request] deposit ${found.deposit.id} not checked: ${e?.message ?? e}`
      )
    }
  }
  res.json({ request: buyerRequestView(found.deposit, found.enquiry, await askOfRequest(req.scope, found.enquiry.id, shop.partner.id)) })
}
