/** POST /link/maker-orders — #3062: an instance sends (or re-sends, or edits) the lines a JYT maker ships. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { placeMakerOrderWorkflow } from "../../../workflows/jyt-link/maker-orders"
import type { LinkMakerOrderBody } from "./validators"

export const POST = async (req: MedusaRequest<LinkMakerOrderBody>, res: MedusaResponse) => {
  const { result } = await placeMakerOrderWorkflow(req.scope).run({
    input: { caller: linkCaller(req), order: req.validatedBody as any },
  })
  res.json(result)
}
