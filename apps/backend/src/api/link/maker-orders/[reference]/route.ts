/** GET /link/maker-orders/:reference — #3062: where THIS partner's maker order stands (the instance polls it). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerMakerOrderDeps, makerOrderStatus } from "../../../../lib/jyt-link-maker-orders"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(
    await makerOrderStatus(containerMakerOrderDeps(req.scope), linkCaller(req), String(req.params.reference || ""))
  )
}
