import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { findPartnerOrderLink, viewPartnerOrderLink } from "../../../../lib/partner-order-link"

/**
 * PUBLIC (the token is the permission): the one order a partner's email link
 * opens. READS ONLY. Mail scanners open every link in an email, so nothing may
 * ever change on a GET here, whatever `?action=` the page was opened with.
 * An expired or revoked link answers 200 with its state and no order.
 *
 * @route GET /partners/order-links/:token
 */
export const GET = async (req: MedusaRequest & { params: { token: string } }, res: MedusaResponse) => {
  const link = await findPartnerOrderLink(req.scope, req.params.token)
  res.setHeader("Cache-Control", "no-store")
  res.json({ link: await viewPartnerOrderLink(req.scope, link) })
}
