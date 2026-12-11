import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { batchVariantImagesWorkflow } from "@medusajs/medusa/core-flows"
import {
  assertStoreOwnsProduct,
  missingOwnedIds,
  validatePartnerStoreAccess,
} from "../../../../../../../../helpers"

type BatchVariantImagesBody = {
  add?: string[]
  remove?: string[]
}

export const POST = async (
  req: AuthenticatedMedusaRequest<BatchVariantImagesBody>,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )
  await assertStoreOwnsProduct(store, req.params.productId, req.scope, {
    variantId: req.params.variantId,
  })

  const body = (req.validatedBody ?? (req.body as BatchVariantImagesBody)) ?? {}
  const add = Array.isArray(body.add) ? body.add : []
  const remove = Array.isArray(body.remove) ? body.remove : []

  // The image ids in the body must be images of THIS product — otherwise a
  // partner could attach (or detach) another store's image to their variant.
  if (add.length || remove.length) {
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: products } = await query.graph({
      entity: "products",
      fields: ["id", "images.id"],
      filters: { id: req.params.productId },
    })
    const ownImageIds = (((products?.[0] as any)?.images || []) as any[]).map(
      (i) => i?.id
    )
    if (missingOwnedIds(ownImageIds, [...add, ...remove]).length) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Image not found on this product")
    }
  }

  const { result } = await batchVariantImagesWorkflow(req.scope).run({
    input: {
      variant_id: req.params.variantId,
      add,
      remove,
    },
  })

  res.status(200).json({
    added: result.added,
    removed: result.removed,
  })
}
