import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { addTagToStore, listStoreTags, parseTagListParams } from "../../../lib/partner-product-tags"
import { getPartnerStore, tryGetPartnerStore } from "../helpers"

/**
 * Tags are global in core. A partner reads and adds them through the
 * `store ↔ product_tag` link (`src/links/store-product-tag-link.ts`); the
 * rules live in `src/lib/partner-product-tags.ts`.
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await tryGetPartnerStore(req.auth_context, req.scope)
  if (!store) {
    const { limit, offset } = parseTagListParams(req.query as any)
    return res.json({ product_tags: [], count: 0, offset, limit })
  }

  const { product_tags, count, limit, offset } = await listStoreTags(req.scope, store, req.query as any)

  res.json({ product_tags, count, offset, limit })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await getPartnerStore(req.auth_context, req.scope)

  const { value } = req.validatedBody as { value: string }
  const product_tag = await addTagToStore(req.scope, store, value)

  res.status(201).json({ product_tag })
}
