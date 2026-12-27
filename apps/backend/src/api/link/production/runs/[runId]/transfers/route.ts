/** GET /link/production/runs/:runId/transfers — the maker's shipments of the finished pieces. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { linkRunTransfers } from "../../../../../../lib/jyt-link-production"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const transfers = await linkRunTransfers(req.scope, linkCaller(req), req.params.runId)
  res.json({ transfers, count: transfers.length })
}
