/** POST /link/payu/session — #343: start a PayU payment on the right merchant account. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { containerLinkPayuDeps, linkPayuSession } from "../../../../lib/jyt-link-payu"
import type { LinkPayuSessionBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkPayuSessionBody>, res: MedusaResponse) => {
  const out = await linkPayuSession(containerLinkPayuDeps(req.scope), linkCaller(req), req.validatedBody)
  res.json(out)
}
