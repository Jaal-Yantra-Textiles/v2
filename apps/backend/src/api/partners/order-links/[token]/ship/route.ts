import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { shipOrderViaLink } from "../../../../../lib/partner-order-link"
import { actOnOrderLink } from "../../respond"
import { PartnerOrderLinkShipReq } from "../../validators"

/**
 * PUBLIC (the token is the permission): the partner gives the courier and the
 * tracking number of a parcel they sent. Books nothing with any courier.
 *
 * @route POST /partners/order-links/:token/ship
 */
export const POST = async (req: MedusaRequest<PartnerOrderLinkShipReq> & { params: { token: string } }, res: MedusaResponse) =>
  actOnOrderLink(req, res, (link) => shipOrderViaLink(req.scope, link, req.validatedBody as PartnerOrderLinkShipReq))
