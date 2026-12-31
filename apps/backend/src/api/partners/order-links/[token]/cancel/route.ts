import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { cancelOrderViaLink } from "../../../../../lib/partner-order-link"
import { actOnOrderLink } from "../../respond"
import { PartnerOrderLinkCancelReq } from "../../validators"

/**
 * PUBLIC (the token is the permission): the partner cancels an order they have
 * not confirmed yet, and says why. The same workflow as the admin's cancel.
 *
 * @route POST /partners/order-links/:token/cancel
 */
export const POST = async (req: MedusaRequest<PartnerOrderLinkCancelReq> & { params: { token: string } }, res: MedusaResponse) =>
  actOnOrderLink(req, res, (link) => cancelOrderViaLink(req.scope, link, req.validatedBody as PartnerOrderLinkCancelReq))
