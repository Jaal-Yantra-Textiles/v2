import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { finishCallback } from "../../../lib/social-sign-in/flow"
import { sendPlainPage } from "../../../lib/social-sign-in/page"

/**
 * GET /social-sign-in/callback: the one address Google and Facebook send
 * shoppers of every store back to. Outside /store (the browser has no key).
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  let to: string | null = null
  try {
    to = await finishCallback(req.scope, req.query as Record<string, unknown>)
  } catch (e: any) {
    // Never the query: it holds the provider's code.
    ;(req.scope.resolve(ContainerRegistrationKeys.LOGGER) as any).error(`[social-sign-in] callback failed: ${e?.message ?? e}`)
  }
  if (!to) {
    return sendPlainPage(res, 400, "This sign-in has ended", [
      "It was already used, or it took too long.",
      "Please go back to the shop and try again.",
    ])
  }
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.redirect(303, to)
}
