/**
 * @route POST /partners/purchase-bills/:id/pay-card: a card page for what is due now, in the partner's own currency
 * @scope partner (the buyer; stores that do not sell in rupees)
 *
 * Takes no body: the amount is what the bill says is due, the currency is the
 * partner's store currency, the rate is the ECB reference rate of the day.
 * The quote is frozen on the payment and shown back; the page is good for 30
 * minutes. Nothing is counted here: only Stripe's signed webhook records it.
 *
 * Success: 200 -> { bill, card: { url, expires_at, quote } }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { openPurchaseBillCardPayment } from "../../../../../lib/payments/purchase-bill-stripe"
import { purchaseBillLockKey } from "../../../../../workflows/inventory_orders/purchase-bill"
import { getPartnerFromAuthContext } from "../../../helpers"
import { readPurchaseBill } from "../../lib/read-bill"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  // The same lock as the rupee link and refunds: one thing moves a bill's money at a time.
  const locking: any = req.scope.resolve(Modules.LOCKING)
  const card = await locking.execute(
    purchaseBillLockKey(req.params.id),
    () => openPurchaseBillCardPayment(req.scope, { bill_id: req.params.id, buyer_partner_id: partner.id }),
    { timeout: 30 }
  )
  const bill = await readPurchaseBill(req.scope, partner.id, req.params.id)
  res.json({ bill, card: { url: card.url, expires_at: card.expires_at, quote: card.quote } })
}
