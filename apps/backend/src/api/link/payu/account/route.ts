/**
 * GET /link/payu/account — #343: whose PayU account this partner's buyers pay
 * into, and whether it is a test one. No key, salt or account id.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkPayuDeps } from "../../../../lib/jyt-link-payu"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const m = await containerLinkPayuDeps(req.scope).merchantFor(linkCaller(req).partner_id)
  res.json(m ? { ready: true, merchant: m.merchant, mode: m.mode } : { ready: false })
}
