import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { batchLinkProductsToCategoryWorkflow } from "@medusajs/medusa/core-flows"
import { validatePartnerEntityOwnership } from "../../../helpers"
import { assertStoreOwnsProductIds } from "../../../product-collections/[id]/products/store-products"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerEntityOwnership(
    req.auth_context,
    "product_categories",
    req.params.id,
    req.scope
  )

  const { add, remove } = req.body as { add?: string[]; remove?: string[] }

  // Validate both ends: the product ids in the body must be this partner's.
  await assertStoreOwnsProductIds(
    store,
    [...(Array.isArray(add) ? add : []), ...(Array.isArray(remove) ? remove : [])],
    req.scope,
    partner.id
  )

  await batchLinkProductsToCategoryWorkflow(req.scope).run({
    input: {
      id: req.params.id,
      add,
      remove,
    },
  })

  res.json({ product_category: { id: req.params.id } })
}
