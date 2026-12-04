import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { assertProductAccess } from "../../lib/assert-product-ownership"
import { notifySellerOfMakerEdit, pickMakerSpecFields } from "../../../../../lib/maker-products"
import { upsertProductSpecWorkflow } from "../../../../../workflows/products/upsert-product-spec"
import { PRODUCT_SPEC_MODULE } from "../../../../../modules/product-spec"
import type { PartnerProductSpecReqType } from "../../validators"
import { revalidateProductStorefronts } from "../../../../../workflows/products/lib/revalidate-product-storefronts"

/**
 * Read the production spec for one of the partner's own products (#1342).
 *
 * Returns `null` when the partner has not written one — an absent spec is the
 * normal state for most products, not an error.
 *
 * @route GET /partners/products/:id/spec
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const productId = req.params.id
  // #2732: the product's maker may read it too.
  await assertProductAccess(req, productId, { allowMaker: true })

  const service: any = req.scope.resolve(PRODUCT_SPEC_MODULE)
  const spec = await service.findByProduct(productId)

  return res.json({ spec })
}

/**
 * Create or update the production spec — weave, parameters, colour palette and
 * partner-defined fields — for one of the partner's own products (#1342).
 *
 * `colors` and `fields` replace what is stored when present; omitting them
 * leaves the existing entries alone.
 *
 * @route POST /partners/products/:id/spec
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerProductSpecReqType>,
  res: MedusaResponse
) => {
  const productId = req.params.id
  const { partner, via } = await assertProductAccess(req, productId, { allowMaker: true })

  // #2732: a maker writes how it is made; custom-order switches and the
  // buyer-facing options stay the seller's.
  const data = via === "maker" ? pickMakerSpecFields(req.validatedBody as any) : req.validatedBody

  const { result } = await upsertProductSpecWorkflow(req.scope).run({
    input: { product_id: productId, data },
  })

  if (via === "maker") {
    void notifySellerOfMakerEdit(req.scope, { product_id: productId, maker_partner_id: partner.id, what: "the production spec" })
  }

  // Show the new spec on the storefront now, not at the next cache expiry.
  // Never blocks or fails the save.
  void revalidateProductStorefronts(req.scope, [productId])

  return res.json({ spec: result })
}
