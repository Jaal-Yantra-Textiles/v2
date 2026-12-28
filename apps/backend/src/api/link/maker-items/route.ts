/** GET /link/maker-items — #3062: THIS partner's maker agreements, to mark its own products with. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { containerMakerOrderDeps, listMakerItems } from "../../../lib/jyt-link-maker-orders"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await listMakerItems(containerMakerOrderDeps(req.scope), linkCaller(req)))
}
