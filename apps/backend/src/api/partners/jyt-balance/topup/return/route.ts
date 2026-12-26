/**
 * POST /partners/jyt-balance/topup/return — #3062: where PayU sends the
 * browser after a balance top-up (success or failure). No sign-in: it is a
 * form post from PayU's page. Only the txnid is read, PayU itself is asked
 * whether the money arrived, and the browser goes on to the portal.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { completeTopupReturn, containerBalanceDeps } from "../../../../../lib/jyt-balance"

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const body = (req.body || {}) as Record<string, any>
  res.redirect(302, await completeTopupReturn(containerBalanceDeps(req.scope).payu, String(body.txnid || "")))
}
