/**
 * @route GET /partners/designs/:designId/finished-price — one price for the
 *   finished design (founder 2026-12-29): the fabric chosen for it, and for
 *   each maker's firm estimate the total, the price per piece and what is due
 *   now if both go on one bill.
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readFinishedDesignPrice } from "../../../../../lib/finished-design-price"
import { assertPartnerOwnsDesign } from "../../helpers"

export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  res.json({ finished_price: await readFinishedDesignPrice(req.scope, { producer_partner_id: partner.id, design_id: design.id }) })
}
