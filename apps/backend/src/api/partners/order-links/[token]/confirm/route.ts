import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { confirmOrderViaLink } from "../../../../../lib/partner-order-link"
import { actOnOrderLink } from "../../respond"

/**
 * PUBLIC (the token is the permission): the partner confirms the order. The
 * same code as the portal's Start. Only ever a POST, pressed on the page.
 *
 * @route POST /partners/order-links/:token/confirm
 */
export const POST = async (req: MedusaRequest & { params: { token: string } }, res: MedusaResponse) =>
  actOnOrderLink(req, res, (link) => confirmOrderViaLink(req.scope, link))
