/** POST /link/maker-orders/cancel — #3062: the instance withdraws a maker order (possible until a label exists). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { cancelMakerOrderWorkflow } from "../../../../workflows/jyt-link/maker-orders"
import type { LinkMakerOrderCancelBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkMakerOrderCancelBody>, res: MedusaResponse) => {
  const { reference_id } = req.validatedBody as LinkMakerOrderCancelBody
  const { result } = await cancelMakerOrderWorkflow(req.scope).run({
    input: { caller: linkCaller(req), reference_id },
  })
  res.json(result)
}
