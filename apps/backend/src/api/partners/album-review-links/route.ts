import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"

import { albumReviewHeader, albumReviewKind, loadAlbumReview } from "../../../lib/album-review"
import { MEDIA_MODULE } from "../../../modules/media"
import { getPartnerFromAuthContext } from "../helpers"

/**
 * Albums we asked this partner about (#2909 S2, for the partner apps): open
 * ones first, newest first. Revoked links are left out; expired ones stay so a
 * partner can see what they answered.
 *
 * FABRIC albums are listed only with `?include_fabric=true`. The apps already
 * on phones draw the piece form (spinning, per-piece ranges) for every row
 * here, and a fabric album cannot be answered with it, so a client has to say
 * it knows the fabric form before it is shown one. The WhatsApp link (the web
 * page) always works.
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
  const withFabric = String((req.query as any)?.include_fabric ?? "") === "true"
  const shown = (links ?? []).filter((l: any) => withFabric || albumReviewKind(l) !== "fabric")
  const album_reviews = await Promise.all(
    shown.map(async (link: any) => {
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
