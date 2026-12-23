import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { draftProductsFromAlbumReview } from "../../../../../../../../lib/album-review-products"
import { MEDIA_MODULE } from "../../../../../../../../modules/media"
import { PARTNER_MODULE } from "../../../../../../../../modules/partner"
import { AdminDraftAlbumProductsReq } from "../../validators"

/**
 * Turn a review link's answered pieces into DRAFT products (#2909): one per
 * piece, its photos as images, spinning + the partner's ₹ ranges in the
 * description and metadata, on no sales channel. `preview` (the default)
 * writes nothing and returns the plan. Pieces already drafted are skipped.
 *
 * A FABRIC link drafts one product per fabric (fibre, width, metres, ₹ per
 * metre). `to_partner_store: true` puts the drafts in the link partner's own
 * store sales channel instead of none; nothing is sent to the partner.
 *
 * @route POST /admin/medias/folders/:folderId/review-links/:linkId/draft-products
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminDraftAlbumProductsReq>,
  res: MedusaResponse
) => {
  const { folderId, linkId } = req.params as { folderId: string; linkId: string }
  const media: any = req.scope.resolve(MEDIA_MODULE)
  const link = await media.retrieveAlbumReviewLink(linkId).catch(() => null)
  if (!link || link.folder_id !== folderId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Review link ${linkId} not found`)
  }
  const body = req.validatedBody as AdminDraftAlbumProductsReq
  const partner = link.partner_id
    ? await (req.scope.resolve(PARTNER_MODULE) as any).retrievePartner(link.partner_id).catch(() => null)
    : null
  const out = await draftProductsFromAlbumReview(req.scope, link, {
    preview: body.preview !== false,
    price_from: body.price_from ?? "none",
    title_prefix: body.title_prefix ?? null,
    card_keys: body.card_keys ?? null,
    partner_name: partner?.name ?? null,
    use_analysis: body.use_analysis !== false,
    to_partner_store: body.to_partner_store === true,
    actor_id: req.auth_context?.actor_id ?? null,
  })
  res.json({
    preview: out.preview,
    kind: out.kind,
    // Where the drafts go: null = no sales channel (the default).
    store: out.store,
    to_create: out.to_create,
    with_analysis: out.plan.filter((p) => !p.skipped && p.textile_analysis_id).length,
    created: out.created.map((c) => ({ product_id: c.product_id, title: c.title, piece: c.piece })),
    plan: out.plan,
  })
}
