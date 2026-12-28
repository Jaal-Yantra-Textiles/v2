/**
 * POST /link/stock-orders/received — #3062: the seller's server takes in a
 * delivered stock order. `{ id }` answers `claimed: true` once only (the guard
 * against adding the pieces twice); `{ id, added, note }` then records how
 * adding them went. One row, set under a lock: a plain call.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { recordStockReceipt } from "../../../../lib/jyt-link-stock-receipts"
import type { LinkStockReceivedBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkStockReceivedBody>, res: MedusaResponse) => {
  res.json(await recordStockReceipt(req.scope, linkCaller(req).partner_id, req.validatedBody as LinkStockReceivedBody))
}
