import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { shipCarriersViaLink } from "../../../../../lib/partner-order-link"
import { readOrderLink } from "../../respond"

/**
 * PUBLIC (the token is the permission): the couriers the Ship form offers.
 * READS ONLY.
 *
 * @route GET /partners/order-links/:token/shipment-carriers
 */
export const GET = async (req: MedusaRequest & { params: { token: string } }, res: MedusaResponse) =>
  readOrderLink(req, res, (link) => shipCarriersViaLink(req.scope, link))
