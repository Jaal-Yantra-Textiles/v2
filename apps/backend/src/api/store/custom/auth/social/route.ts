import type { MedusaResponse, MedusaStoreRequest } from "@medusajs/framework/http"

import { availableProviders, shopOfKey } from "../../../../../lib/social-sign-in/flow"

/** GET /store/custom/auth/social?host=shop.example: the sign-in buttons this shop can show. */
export const GET = async (req: MedusaStoreRequest, res: MedusaResponse) => {
  const shop = await shopOfKey(req.scope, req.publishable_key_context?.sales_channel_ids)
  res.json({ providers: await availableProviders(req.scope, shop, req.query.host) })
}
