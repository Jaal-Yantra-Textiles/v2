/** POST /link/payu/refund — #343: refund one of THIS partner's captured txnids. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkPayuDeps, linkPayuRefund } from "../../../../lib/jyt-link-payu"
import type { LinkPayuRefundBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkPayuRefundBody>, res: MedusaResponse) => {
  const out = await linkPayuRefund(containerLinkPayuDeps(req.scope), linkCaller(req), req.validatedBody)
  res.json(out)
}
