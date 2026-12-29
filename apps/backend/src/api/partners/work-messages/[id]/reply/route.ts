import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { replyToProducer } from "../../../../../lib/work-messages"
import { sendAnswer, signedInPartnerId } from "../../respond"
import type { WorkMessageReplyReq } from "../../validators"

/** POST /partners/work-messages/:id/reply: the maker answers a message they were sent. */
export const POST = async (req: AuthenticatedMedusaRequest<WorkMessageReplyReq>, res: MedusaResponse) => {
  const callerId = await signedInPartnerId(req)
  await sendAnswer(req, res, callerId, await replyToProducer(req.scope, callerId, { message_id: req.params.id, ...req.validatedBody }))
}
