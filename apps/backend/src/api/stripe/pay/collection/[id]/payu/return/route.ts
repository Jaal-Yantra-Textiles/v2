import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { settleReturnedBuyer } from "../../../../../../../lib/payments/order-link-payu"

/**
 * PayU sends the buyer back here (a form post, paid or not). Nothing in the
 * post is read: PayU itself is asked, then the page shows how it went.
 */
const back = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  try {
    await settleReturnedBuyer(req.scope, id)
  } catch (e: any) {
    // The webhook or the reconcile job still records it.
    const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
    logger.warn(`[pay-collection] buyer back from PayU on ${id}, not settled yet: ${e?.message ?? e}`)
  }
  res.redirect(303, `/stripe/pay/collection/${encodeURIComponent(id)}?from=payu`)
}

export const POST = back
export const GET = back
