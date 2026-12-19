import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { presentAlbumReviewLink } from "../../../../../../../lib/album-review"
import { MEDIA_MODULE } from "../../../../../../../modules/media"

/**
 * Revoke a review link (#2909). The page then says the link has expired and
 * shows nothing; the answers already given are kept.
 *
 * @route DELETE /admin/medias/folders/:folderId/review-links/:linkId
 */
export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { folderId, linkId } = req.params as { folderId: string; linkId: string }
  const media: any = req.scope.resolve(MEDIA_MODULE)
  const link = await media.retrieveAlbumReviewLink(linkId).catch(() => null)
  if (!link || link.folder_id !== folderId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Review link ${linkId} not found`)
  }
  const updated = link.revoked_at
    ? link
    : await media.updateAlbumReviewLinks({ id: linkId, revoked_at: new Date() })
  res.json({ review_link: presentAlbumReviewLink(updated) })
}
