import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { isAlbumReviewUsable } from "../../../../../../../../lib/album-review"
import { clubAlbumReviewPhotos } from "../../../../../../../../lib/album-review-preclub"
import { MEDIA_MODULE } from "../../../../../../../../modules/media"
import { AdminClubAlbumReviewPhotosReq } from "../../validators"

/**
 * Staff club photos of the same fabric / piece on a review link BEFORE the
 * partner answers (#2909), so he sees one card for them and answers once.
 * A group may carry an `answer` (from numbers written on the photos): the
 * card then shows it PREFILLED for the partner to check. A prefilled card is
 * not answered until he saves it.
 *
 * Only photos the partner has not answered: one he answered himself (or one
 * in a group he answered) refuses the whole request and names the ids. Staff
 * clubs and prefills can be redone. The partner can still take a photo out of
 * a staff-made group on his page.
 *
 * `clear_unanswered: true` first undoes every club and prefill he has not
 * answered.
 * `preview: true` writes nothing. Nothing is sent to the partner, but a live
 * link shows the new cards the next time his page loads.
 *
 * Like the other admin routes on a link, this works on a revoked or expired
 * link too (nobody sees it); `link_usable` says which.
 *
 * @route POST /admin/medias/folders/:folderId/review-links/:linkId/groups
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminClubAlbumReviewPhotosReq>,
  res: MedusaResponse
) => {
  const { folderId, linkId } = req.params as { folderId: string; linkId: string }
  const media: any = req.scope.resolve(MEDIA_MODULE)
  const link = await media.retrieveAlbumReviewLink(linkId).catch(() => null)
  if (!link || link.folder_id !== folderId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Review link ${linkId} not found`)
  }
  const body = req.validatedBody as AdminClubAlbumReviewPhotosReq
  const preview = body.preview === true
  const plan = await clubAlbumReviewPhotos(req.scope, link, {
    groups: body.groups ?? [],
    clear: body.clear_unanswered === true,
    preview,
  })
  res.json({
    preview,
    groups_written: plan.groups_written,
    photos_clubbed: plan.photos_clubbed,
    cards_before: plan.cards_before,
    cards_after: plan.cards_after,
    answered_cards: plan.answered_cards,
    cards_prefilled: plan.cards_prefilled,
    link_usable: isAlbumReviewUsable(link, new Date()),
  })
}
