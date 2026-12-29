import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"

import { shopOfKey, startSignIn } from "../../../../../../lib/social-sign-in/flow"
import type { StartSocialSignIn } from "../validators"

/** POST /store/custom/auth/social/start: where to send the shopper, and the key for their browser's cookie. */
export const POST = async (req: MedusaStoreRequest<StartSocialSignIn>, res: MedusaResponse) => {
  const shop = await shopOfKey(req.scope, req.publishable_key_context?.sales_channel_ids)
  res.setHeader("Cache-Control", "no-store")
  res.json(await startSignIn(req.scope, shop, req.validatedBody))
}
