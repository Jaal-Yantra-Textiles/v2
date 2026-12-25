/**
 * POST /hooks/jyt-link/payu — #343, on a partner's dedicated instance.
 *
 * JYT received PayU's webhook for a txnid this store started and sends a
 * signed nudge `{ token }` (JYT's pass key, aud = this store). The nudge is
 * checked, then handed to Medusa's own payment-webhook path with ONLY the
 * txnid; the provider asks JYT to verify before anything is marked paid.
 * On JYT (and any store without the link) this route does not exist.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { Modules, PaymentWebhookEvents } from "@medusajs/framework/utils"

import { isLinkConfigured } from "../../../../lib/jyt-link"
import { verifyInstanceNotice } from "../../../../lib/jyt-link-notice"

export const JYT_LINK_PAYU_PROVIDER = "jyt-link-payu_jyt-link-payu"

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  if (!isLinkConfigured()) {
    return res.status(404).json({ type: "not_found", message: "Not found" })
  }
  const token = (req.body as any)?.token
  const checked = verifyInstanceNotice(String(token || ""), "payu")
  if (!checked.ok) return res.status(401).json({ message: checked.message })

  const eventBus: any = req.scope.resolve(Modules.EVENT_BUS)
  await eventBus.emit(
    {
      name: PaymentWebhookEvents.WebhookReceived,
      data: {
        provider: JYT_LINK_PAYU_PROVIDER,
        payload: { data: { txnid: checked.claims.txnid }, rawData: "", headers: {} },
      },
    },
    { delay: 2000, attempts: 3 }
  )
  return res.status(200).json({ received: true })
}
