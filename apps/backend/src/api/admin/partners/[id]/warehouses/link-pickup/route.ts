import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkPartnerPickupLocationWorkflow } from "../../../../../../workflows/partners/link-partner-pickup-location"
import { LinkPartnerPickupLocationReq } from "../../../../../partners/warehouses/validators"

/**
 * POST /admin/partners/:id/warehouses/link-pickup — #2818.
 *
 * Link a stock location that already exists to this partner as a pickup-only
 * address (a second site goods are collected from). It never becomes where the
 * partner's finished goods are banked. Parses in the handler, like the sibling
 * warehouse route.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.params.id
  const body = LinkPartnerPickupLocationReq.parse(req.body)

  await linkPartnerPickupLocationWorkflow(req.scope).run({
    input: { partner_id: partnerId, location_id: body.location_id },
  })

  return res.status(200).json({
    partner_id: partnerId,
    location_id: body.location_id,
    role: "pickup",
  })
}
