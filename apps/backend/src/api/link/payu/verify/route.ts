/** POST /link/payu/verify — #343: PayU's own answer for one of THIS partner's txnids. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkPayuDeps, linkPayuVerify } from "../../../../lib/jyt-link-payu"
import type { LinkPayuVerifyBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkPayuVerifyBody>, res: MedusaResponse) => {
  const out = await linkPayuVerify(containerLinkPayuDeps(req.scope), linkCaller(req), req.validatedBody.txnid)
  res.json(out)
}
