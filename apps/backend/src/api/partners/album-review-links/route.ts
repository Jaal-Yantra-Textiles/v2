import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"

import { albumReviewHeader, loadAlbumReview } from "../../../lib/album-review"
import { MEDIA_MODULE } from "../../../modules/media"
import { getPartnerFromAuthContext } from "../helpers"

/**
 * Albums we asked this partner about (#2909 S2, for the partner apps): open
 * ones first, newest first. Revoked links are left out; expired ones stay so a
 * partner can see what they answered.
 *
 * @route GET /partners/album-review-links
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    return res.status(401).json({ message: "Partner authentication required" })
  }
  const media: any = req.scope.resolve(MEDIA_MODULE)
  const links = await media.listAlbumReviewLinks(
    { partner_id: partner.id, revoked_at: null },
    { order: { created_at: "DESC" }, take: 50 }
  )
  const album_reviews = await Promise.all(
    (links ?? []).map(async (link: any) => {
      const data = await loadAlbumReview(req.scope, link)
      return {
        ...albumReviewHeader(link, data.folder.name),
        created_at: link.created_at,
        photo_count: data.photo_count,
        piece_count: data.cards.length,
        answered_cards: data.answered_cards,
        cover_url: data.cards[0]?.photos[0]?.url ?? null,
      }
    })
  )
  album_reviews.sort((a, b) => Number(b.usable) - Number(a.usable))
  res.json({ album_reviews })
}
