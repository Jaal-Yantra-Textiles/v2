/** GET /link/deposit — #3062: THIS partner's deposit with JYT for maker orders. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { containerMakerOrderDeps, linkDeposit } from "../../../lib/jyt-link-maker-orders"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await linkDeposit(containerMakerOrderDeps(req.scope), linkCaller(req)))
}
