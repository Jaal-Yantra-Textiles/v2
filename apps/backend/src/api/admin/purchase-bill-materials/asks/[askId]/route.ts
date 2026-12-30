/**
 * @route POST /admin/purchase-bill-materials/asks/:askId — answer a producer's question about fabric, or close it
 * @scope admin
 *
 * An answer is told to the producer (bell and email). Closing on its own is not.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { answerMaterialAsk, closeMaterialAsk } from "../../../../../lib/material-asks"
import type { AdminMaterialAskReq } from "../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminMaterialAskReq>, res: MedusaResponse) => {
  const { answer, close } = req.validatedBody
  const id = req.params.askId
  let ask = answer ? await answerMaterialAsk(req.scope, { id, answer, actor_id: req.auth_context?.actor_id ?? null }) : null
  if (close) ask = await closeMaterialAsk(req.scope, { id, by: "staff" })
  res.json({ ask })
}
