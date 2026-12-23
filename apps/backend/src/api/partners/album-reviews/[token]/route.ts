import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  albumReviewKind,
  findAlbumReviewLink,
  isAlbumReviewUsable,
  loadAlbumReview,
} from "../../../../lib/album-review"

/**
 * PUBLIC (token-as-auth) album review page data (#2909): the folder's photos
 * as cards with the answers so far. No partner session: opened from WhatsApp.
 * A revoked or expired link answers 200 with `usable: false` and no photos.
 *
 * @route GET /partners/album-reviews/:token
 */
export const GET = async (
  req: MedusaRequest & { params: { token: string } },
  res: MedusaResponse
) => {
  const link = await findAlbumReviewLink(req.scope, req.params.token)
  const usable = isAlbumReviewUsable(link, new Date())
  const header = { label: link.label, usable, expires_at: link.expires_at, kind: albumReviewKind(link) }
  if (!usable) {
    res.json({ review: header, photo_count: 0, cards: [], answered_cards: 0 })
    return
  }
  const data = await loadAlbumReview(req.scope, link)
  res.json({ review: { ...header, folder_name: data.folder.name }, ...data })
}
