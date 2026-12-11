import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { batchLinkProductsToCollectionWorkflow } from "@medusajs/medusa/core-flows"
import { validatePartnerEntityOwnership } from "../../../helpers"
import { assertStoreOwnsProductIds } from "./store-products"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { partner, store } = await validatePartnerEntityOwnership(
    req.auth_context,
    "product_collections",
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

  await batchLinkProductsToCollectionWorkflow(req.scope).run({
    input: {
      id: req.params.id,
      add,
      remove,
    },
  })

  res.json({ collection: { id: req.params.id } })
}
