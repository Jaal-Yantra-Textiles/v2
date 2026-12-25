import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { processPartnerPayuWebhook } from "./lib"

/**
 * POST /webhooks/payu/partner — the webhook URL a partner sets in THEIR OWN
 * PayU dashboard, so a payment confirms even when the buyer closes the page
 * after paying.
 *
 *   on JYT:                 https://<JYT api host>/webhooks/payu/partner
 *   on a dedicated instance: https://<instance api_url>/webhooks/payu/partner
 *
 * Every gate is in ./lib (key → one partner row → hash with that salt →
 * session match → PayU verify_payment → shared completion). JYT's own account
 * stays on Medusa's /hooks/payment/payu_payu.
 *
 * Always 200 once decided, so PayU stops retrying; completion is idempotent
 * and the reconcile-pending-payu-payments job catches anything missed.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)

  // PayU posts application/x-www-form-urlencoded.
  let payload = (req.body || {}) as Record<string, any>
  if ((!payload || !Object.keys(payload).length) && (req as any).rawBody) {
    payload = Object.fromEntries(new URLSearchParams((req as any).rawBody.toString()))
  }

  try {
    const out = await processPartnerPayuWebhook(req.scope, payload)
    return res.status(200).json({ received: true, ...out })
  } catch (e: any) {
    logger.error(`[PayU partner webhook] failed for txnid=${payload?.txnid}: ${e.message}`)
    return res.status(200).json({ received: true, completed: false, error: e.message })
  }
}
