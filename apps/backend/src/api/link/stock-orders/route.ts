/** GET /link/stock-orders — #3062: THIS seller's delivered stock orders their server has not taken in yet. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { listStockToReceive } from "../../../lib/jyt-link-stock-receipts"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await listStockToReceive(req.scope, linkCaller(req).partner_id))
}
