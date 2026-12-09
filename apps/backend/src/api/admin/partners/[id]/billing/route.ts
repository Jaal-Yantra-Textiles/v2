import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { PARTNER_BILLING_MODULE } from "../../../../../modules/partner_billing"

/**
 * GET /admin/partners/:id/billing — the partner's monthly bills (newest
 * first) and billing offers (#2732).
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  const billing: any = req.scope.resolve(PARTNER_BILLING_MODULE)
  const [bills, offers] = await Promise.all([
    billing.listPartnerBills({ partner_id: partnerId }, { take: 36, order: { period_start: "DESC" } }),
    billing.listPartnerBillingOffers({ partner_id: partnerId }, { take: 100, order: { created_at: "DESC" } }),
  ])
  res.json({ bills, offers })
}
