import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { forPartner, readHandmadeShawl, recordPartnerSays } from "../../../../../lib/gst/handmade-shawls"
import { assertProductAccess } from "../../lib/assert-product-ownership"
import type { PartnerSaysHandmadeReqType } from "./validators"

/** GET /partners/products/:id/handmade-shawl — what the partner told us, and whether JYT confirmed it. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  await assertProductAccess(req, req.params.id)
  res.json({ handmade_shawl: forPartner(await readHandmadeShawl(req.scope, req.params.id)) })
}

/**
 * POST /partners/products/:id/handmade-shawl — the partner says it is (or is
 * not) handmade. 🔴 This only informs JYT staff: the GST rate stays as it is.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerSaysHandmadeReqType>,
  res: MedusaResponse
) => {
  const { partner } = await assertProductAccess(req, req.params.id)
  const saved = await recordPartnerSays(req.scope, {
    product_id: req.params.id,
    handmade: req.validatedBody.handmade,
    partner_id: partner.id,
  })
  res.json({ handmade_shawl: forPartner(saved) })
}
