/**
 * GET  /link/production/task-templates — JYT's templates plus this store's own.
 * POST /link/production/task-templates — make one of its own, once per reference_id.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { answerLink, linkCreateTaskTemplate, linkListTaskTemplates } from "../../../../lib/jyt-link-production"
import type { LinkTaskTemplateCreateBody } from "../validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  await answerLink(res, () => linkListTaskTemplates(req.scope, linkCaller(req)))
}

export const POST = async (req: MedusaRequest<LinkTaskTemplateCreateBody>, res: MedusaResponse) => {
  await answerLink(
    res,
    () => linkCreateTaskTemplate(req.scope, linkCaller(req), req.validatedBody as any),
    (o) => (o.replayed ? 200 : 201)
  )
}
