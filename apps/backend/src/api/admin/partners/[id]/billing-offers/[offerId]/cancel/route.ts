import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_BILLING_MODULE } from "../../../../../../../modules/partner_billing"

/**
 * POST /admin/partners/:id/billing-offers/:offerId/cancel — stop an offer
 * before the next bill uses it. Bills already made keep what they used.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const billing: any = req.scope.resolve(PARTNER_BILLING_MODULE)
  const offer = await billing.retrievePartnerBillingOffer(String(req.params.offerId)).catch(() => null)
  if (!offer || offer.partner_id !== String(req.params.id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Offer not found for this partner")
  }
  const updated = offer.status === "active"
    ? await billing.updatePartnerBillingOffers({ id: offer.id, status: "cancelled" })
    : offer
  res.json({ offer: updated })
}
