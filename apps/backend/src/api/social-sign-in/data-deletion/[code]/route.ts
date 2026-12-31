import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { sendPlainPage } from "../../../../lib/social-sign-in/page"
import { SOCIAL_SIGN_IN_MODULE } from "../../../../modules/social_sign_in"

/** GET /social-sign-in/data-deletion/:code: what became of a deletion request. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const code = String(req.params.code ?? "")
  const [request] = /^[a-f0-9]{24}$/.test(code)
    ? await (req.scope.resolve(SOCIAL_SIGN_IN_MODULE) as any).listSocialDataDeletions({ confirmation_code: code }, { take: 1 })
    : []
  if (!request) return sendPlainPage(res, 404, "Request not found", ["Please check the address."])
  return sendPlainPage(res, 200, "Your Facebook data is deleted", [
    request.removed
      ? "We removed the link between your Facebook account and your shop account. It was all we kept from Facebook."
      : "We looked, and we kept nothing from Facebook about you.",
    "Orders you placed, and an account you made with your email, are the shop's own records and stay. Write to the shop to have those removed.",
  ])
}
