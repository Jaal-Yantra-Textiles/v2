/**
 * POST /link/production/task-templates/:id/delete — delete one of this store's
 * own templates (the link speaks POST only; the signed body is `{}`). JYT's are
 * refused, another partner's are "not found".
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../../../lib/jyt-link"
import { answerLink, linkDeleteTaskTemplate } from "../../../../../../lib/jyt-link-production"

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  await answerLink(res, () => linkDeleteTaskTemplate(req.scope, linkCaller(req), req.params.id))
}
