/** POST /link/shipping/book — #343: book on JYT's carrier account, from the partner's location, recorded against the partner. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkShippingDeps, linkBook } from "../../../../lib/jyt-link-shipping"
import type { LinkBookBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkBookBody>, res: MedusaResponse) => {
  const out = await linkBook(containerLinkShippingDeps(req.scope), linkCaller(req), req.validatedBody as any)
  res.status(out.reused ? 200 : 201).json(out)
}
