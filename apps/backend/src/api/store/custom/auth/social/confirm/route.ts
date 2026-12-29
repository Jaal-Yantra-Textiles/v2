import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"

import { confirmEmail, shopOfKey } from "../../../../../../lib/social-sign-in/flow"
import type { SocialSignInCode } from "../validators"

/**
 * POST /store/custom/auth/social/confirm: finish after the emailed code.
 * The bearer is the token `POST /auth/customer/email-otp { email, code }` gave.
 */
export const POST = async (req: MedusaStoreRequest<SocialSignInCode>, res: MedusaResponse) => {
  const shop = await shopOfKey(req.scope, req.publishable_key_context?.sales_channel_ids)
  res.setHeader("Cache-Control", "no-store")
  res.json(await confirmEmail(req.scope, shop, (req as any).auth_context, req.validatedBody))
}
