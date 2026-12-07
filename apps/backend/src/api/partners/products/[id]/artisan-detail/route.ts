import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { assertProductAccess } from "../../lib/assert-product-ownership"
import { notifySellerOfMakerEdit, pickMakerArtisanFields } from "../../../../../lib/maker-products"
import { upsertArtisanProductDetailWorkflow } from "../../../../../workflows/products/upsert-artisan-product-detail"
import { ARTISAN_PRODUCT_DETAIL_MODULE } from "../../../../../modules/artisan-product-detail"
import type { PartnerArtisanProductDetailReqType } from "../../validators"

/**
 * Read the artisan detail for one of the partner's own products (#859 S3).
 *
 * @route GET /partners/products/:id/artisan-detail
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const productId = req.params.id
  // #2732: the product's maker may read it too.
  await assertProductAccess(req, productId, { allowMaker: true })

  const service: any = req.scope.resolve(ARTISAN_PRODUCT_DETAIL_MODULE)
  const detail = await service.findByProduct(productId)

  return res.json({ artisan_detail: detail })
}

/**
 * Create or update the artisan "made-to-order & maker story" detail for one of
 * the partner's own products (#859 S3 / #862).
 *
 * @route POST /partners/products/:id/artisan-detail
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerArtisanProductDetailReqType>,
  res: MedusaResponse
) => {
  const productId = req.params.id
  const { partner, via } = await assertProductAccess(req, productId, { allowMaker: true })

  // #2732: a maker writes only the story, lead time and production photos —
  // made-to-order and the minimum order stay the seller's decisions.
  const data = via === "maker" ? pickMakerArtisanFields(req.validatedBody as any) : req.validatedBody

  const { result } = await upsertArtisanProductDetailWorkflow(req.scope).run({
    input: { product_id: productId, data },
  })

  if (via === "maker") {
    const keys = Object.keys(data)
    const what = keys.length === 1 && keys[0] === "production_photos" ? "the production photos and documents" : "the maker story"
    void notifySellerOfMakerEdit(req.scope, { product_id: productId, maker_partner_id: partner.id, what })
  }

  return res.json({ artisan_detail: result })
}
