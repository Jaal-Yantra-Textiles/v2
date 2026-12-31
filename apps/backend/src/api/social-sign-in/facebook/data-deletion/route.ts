import { randomBytes } from "crypto"

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { facebookAppOfRequest, socialCallbackUrl } from "../../../../lib/social-sign-in/apps"
import { forgetFacebookPerson } from "../../../../lib/social-sign-in/identity"
import { SOCIAL_SIGN_IN_MODULE } from "../../../../modules/social_sign_in"

/**
 * POST /social-sign-in/facebook/data-deletion: Meta's "Data deletion request
 * URL", for JYT's app and every partner's. The signature says whose app it is.
 *
 * We hold one thing from Facebook: the link between their id and an account.
 * It is deleted here. The account and its orders were made in the shop.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const raw =
    (req.body as any)?.signed_request ?? new URLSearchParams(String((req as any).rawBody ?? "")).get("signed_request")
  const found = await facebookAppOfRequest(req.scope, raw)
  if (!found) return res.status(400).json({ message: "The request isn't signed by an app we know." })

  const removed = await forgetFacebookPerson(req.scope, found.client_id, found.user_id)
  const confirmation_code = randomBytes(12).toString("hex")
  await (req.scope.resolve(SOCIAL_SIGN_IN_MODULE) as any).createSocialDataDeletions({
    provider: "facebook",
    confirmation_code,
    removed,
  })
  const url = socialCallbackUrl().replace(/\/callback$/, `/data-deletion/${confirmation_code}`)
  res.json({ url, confirmation_code })
}
