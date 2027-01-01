import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { shipOrderViaLink } from "../../../../../lib/partner-order-link"
import { actOnOrderLink } from "../../respond"
import { PartnerOrderLinkShipReq } from "../../validators"

/**
 * PUBLIC (the token is the permission): the partner books a courier for the
 * order, on JYT's account, through the portal's own Ship code. Once per link;
 * rate-limited in middlewares.ts. There is no GET here.
 *
 * @route POST /partners/order-links/:token/ship
 */
export const POST = async (req: MedusaRequest<PartnerOrderLinkShipReq> & { params: { token: string } }, res: MedusaResponse) =>
  actOnOrderLink(req, res, (link) => shipOrderViaLink(req.scope, link, req.validatedBody as PartnerOrderLinkShipReq))
