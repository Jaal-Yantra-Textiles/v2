import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { askGuides, type DocsAskBody } from "../../../../lib/docs-ask"

/**
 * POST /web/docs/ask { question }
 *
 * Public, no sign-in: the "Ask" box on jaalyantra.com/docs. Answers only from
 * the partner guides published there and always names the ones it used.
 * Limited per visitor in middlewares.ts and per day in lib/docs-ask/limits.
 */
export const POST = async (req: MedusaRequest<DocsAskBody>, res: MedusaResponse) => {
  res.setHeader("Cache-Control", "no-store")
  const result = await askGuides(req.scope, req.validatedBody.question)
  if (result.status === "busy") {
    return res.status(429).json({ code: "daily_limit", message: "The guides cannot take more questions right now." })
  }
  if (result.status === "unavailable") {
    return res.status(503).json({ code: "unavailable", message: "Asking is not available right now." })
  }
  return res.status(200).json(result)
}
