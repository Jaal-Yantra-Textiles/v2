import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows"
import {
  assertStoreOwnsProduct,
  validatePartnerOwnsEntities,
  validatePartnerStoreAccess,
} from "../../../../helpers"
import { productBodyEntityIds } from "../body-entity-ids"
import { retrievePartnerProductDetail } from "../../../../products/lib/product-detail"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )
  await assertStoreOwnsProduct(store, req.params.productId, req.scope)

  // The read itself is shared with `GET /partners/products/:id` (the partner
  // MCP `get_product` tool), so both answer the same shape.
  const product = await retrievePartnerProductDetail(
    req.scope,
    req.params.productId,
    store?.default_location_id
  )

  res.json({ product })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )
  await assertStoreOwnsProduct(store, req.params.productId, req.scope)

  // Two callers, two body shapes. partner-ui posts the product fields FLAT
  // (`{ title, status, … }`); the MCP tool `update_store_product` declares
  // `bodyParams: ["product", "metadata"]` and therefore nests them under
  // `product`. `updateProducts` ignores unknown keys silently, so the nested
  // shape returned 200 with `ok: true` and wrote NOTHING (verified on prod).
  // Accept both: unwrap `product` when present, keeping top-level `metadata`.
  const raw = req.body as Record<string, any>
  const body =
    raw && typeof raw.product === "object" && raw.product !== null
      ? {
          ...(raw.product as Record<string, any>),
          ...(raw.metadata !== undefined ? { metadata: raw.metadata } : {}),
        }
      : raw
  // A collection or category named in the edit must be the partner's own,
  // as on create: else a partner could file their product (or steal a slot)
  // in JYT's or another partner's collection.
  const { collectionIds, categoryIds } = productBodyEntityIds(body)
  if (collectionIds.length) {
    await validatePartnerOwnsEntities(req.auth_context, "product_collections", collectionIds, req.scope, req.params.id)
  }
  if (categoryIds.length) {
    await validatePartnerOwnsEntities(req.auth_context, "product_categories", categoryIds, req.scope, req.params.id)
  }
  const productService = req.scope.resolve(Modules.PRODUCT) as any
  const updated = await productService.updateProducts(req.params.productId, body)

  res.json({ product: updated })
}

export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { store } = await validatePartnerStoreAccess(
    req.auth_context,
    req.params.id,
    req.scope
  )
  await assertStoreOwnsProduct(store, req.params.productId, req.scope)

  // Use the workflow instead of direct service call so that
  // sales channel links, index engine entries, and remote links
  // are all properly cleaned up
  await deleteProductsWorkflow(req.scope).run({
    input: { ids: [req.params.productId] },
  })

  res.json({ id: req.params.productId, object: "product", deleted: true })
}
