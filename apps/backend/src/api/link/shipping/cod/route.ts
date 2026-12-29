/** GET /link/shipping/cod?pincode= — may this seller take cash on delivery, and at this PIN? JYT's Delhivery answers. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkShippingDeps, linkCodCheck } from "../../../../lib/jyt-link-shipping"
import { LinkCodSchema } from "../validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = LinkCodSchema.safeParse({ pincode: req.query.pincode })
  if (!q.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "pincode must be a 6-digit PIN")
  res.json(await linkCodCheck(containerLinkShippingDeps(req.scope), linkCaller(req), q.data.pincode))
}
