import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"

import { exchangeCode, shopOfKey } from "../../../../../../lib/social-sign-in/flow"
import type { SocialSignInCode } from "../validators"

/** POST /store/custom/auth/social/exchange: the shop's server trades the one-time code for the session. */
export const POST = async (req: MedusaStoreRequest<SocialSignInCode>, res: MedusaResponse) => {
  const shop = await shopOfKey(req.scope, req.publishable_key_context?.sales_channel_ids)
  res.setHeader("Cache-Control", "no-store")
  res.json(await exchangeCode(req.scope, shop, req.validatedBody))
}
