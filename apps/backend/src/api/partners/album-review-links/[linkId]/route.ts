import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"

import {
  albumReviewHeader,
  findPartnerAlbumReviewLink,
  loadAlbumReview,
} from "../../../../lib/album-review"
import { getPartnerFromAuthContext } from "../../helpers"

/**
 * One album review for the signed-in partner (#2909 S2): the same body as the
 * token page (`GET /partners/album-reviews/:token`), so the apps and the web
 * page read one shape. A revoked or expired link has no photos.
 *
 * @route GET /partners/album-review-links/:linkId
 */
export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { linkId: string } },
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    return res.status(401).json({ message: "Partner authentication required" })
  }
  const link = await findPartnerAlbumReviewLink(req.scope, partner.id, req.params.linkId)
  const header = albumReviewHeader(link, null)
  if (!header.usable) {
    return res.json({ review: header, photo_count: 0, cards: [], answered_cards: 0 })
  }
  const data = await loadAlbumReview(req.scope, link)
  res.json({ review: { ...header, folder_name: data.folder.name }, ...data })
}
