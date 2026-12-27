/**
 * POST /link/production/bills/:billId/pay — pay what is due on a maker-job bill.
 * A house store is charged to its JYT ledger (no PayU, no wait); any other
 * store gets the bill's PayU link, made by JYT. Repeat-safe.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { payLinkBill } from "../../../../../../lib/jyt-link-production"

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await payLinkBill(req.scope, linkCaller(req), req.params.billId))
}
