import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readWorkMessages, sendToMaker } from "../../../lib/work-messages"
import { sendAnswer, signedInPartnerId } from "./respond"
import { WorkMessagesQuerySchema, type WorkMessageReq } from "./validators"

/** GET /partners/work-messages?about_type&about_id[&maker_id]: the messages on one piece of work. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const callerId = await signedInPartnerId(req)
  const query = WorkMessagesQuerySchema.safeParse(req.query)
  if (!query.success)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "about_type (production_run, design_inquiry or maker_order) and about_id are required.")
  res.json(await readWorkMessages(req.scope, callerId, query.data))
}

/** POST /partners/work-messages: the producer writes to, or reminds, the maker on their work. */
export const POST = async (req: AuthenticatedMedusaRequest<WorkMessageReq>, res: MedusaResponse) => {
  const callerId = await signedInPartnerId(req)
  await sendAnswer(req, res, callerId, await sendToMaker(req.scope, callerId, req.validatedBody))
}
