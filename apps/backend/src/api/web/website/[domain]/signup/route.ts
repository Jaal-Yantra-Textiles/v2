import { MedusaRequest, MedusaResponse } from "@medusajs/framework"

import {
  isBotSignup,
  recordSignup,
  SIGNUP_ACCEPTED,
  signupInputOf,
  signupWebsiteLimiter,
  type WebsiteSignupBody,
} from "../../../../../lib/website-signups"
import { tooManyRequestsMessage } from "../../../../../lib/design-access/rate-limits"
import { findWebsiteByDomainWorkflow } from "../../../../../workflows/website/find-website-by-domain"

/**
 * POST /web/website/:domain/signup { email, source?, interest?, page_url? }
 *
 * A visitor leaves their email in a store's sign-up box. Saved on THAT
 * store's website only — never on JYT's own newsletter list (the older
 * `/subscribe` route beside this one is JYT's list and stays as it is).
 *
 * Every accepted request gets the same answer, whether the address is new,
 * already there, had unsubscribed, or came from a bot that filled the hidden
 * field. No confirmation email is sent: nothing in this codebase does double
 * opt-in for a store list today.
 */
export const POST = async (req: MedusaRequest<WebsiteSignupBody>, res: MedusaResponse) => {
  const { result: website, errors } = await findWebsiteByDomainWorkflow(req.scope).run({
    input: { domain: req.params.domain },
  })
  if (errors?.length) throw errors

  // Read the trap off the RAW body as well: validation may have reshaped it.
  if (isBotSignup(req.validatedBody as any) || isBotSignup(req.body as any)) {
    return res.status(200).json(SIGNUP_ACCEPTED)
  }

  const cap = signupWebsiteLimiter.hit(`website:${website.id}`)
  if (!cap.allowed) {
    const seconds = Math.max(1, Math.ceil(cap.retryAfterMs / 1000))
    res.setHeader("Retry-After", String(seconds))
    return res.status(429).json({
      code: "rate_limited",
      message: tooManyRequestsMessage(cap.retryAfterMs),
      retry_after_seconds: seconds,
    })
  }

  await recordSignup(req.scope, website.id, signupInputOf(req.validatedBody))
  return res.status(200).json(SIGNUP_ACCEPTED)
}
