/** POST /link/maker-orders — #3062: an instance sends (or re-sends, or edits) the lines a JYT maker ships. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { containerMakerOrderDeps, placeMakerOrder } from "../../../lib/jyt-link-maker-orders"
import type { LinkMakerOrderBody } from "./validators"

export const POST = async (req: MedusaRequest<LinkMakerOrderBody>, res: MedusaResponse) => {
  const out = await placeMakerOrder(containerMakerOrderDeps(req.scope), linkCaller(req), req.validatedBody as any)
  res.json(out)
}
