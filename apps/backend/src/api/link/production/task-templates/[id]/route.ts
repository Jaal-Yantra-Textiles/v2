/**
 * POST   /link/production/task-templates/:id — edit one of this store's own (repeat-safe: same body, same result).
 * JYT's templates are read-only; another partner's are "not found".
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../lib/jyt-link"
import { answerLink, linkUpdateTaskTemplate } from "../../../../../lib/jyt-link-production"
import type { LinkTaskTemplateUpdateBody } from "../../validators"

export const POST = async (req: MedusaRequest<LinkTaskTemplateUpdateBody>, res: MedusaResponse) => {
  await answerLink(res, () => linkUpdateTaskTemplate(req.scope, linkCaller(req), req.params.id, req.validatedBody as any))
}
