import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  albumReviewKind,
  findAlbumReviewLink,
  isAlbumReviewUsable,
  saveAlbumReviewCard,
} from "../../../../../lib/album-review"
import { PartnerSaveAlbumReviewCardReq } from "../validators"

/**
 * PUBLIC (token-as-auth): save one card (#2909). Every photo named gets the
 * same answer and is clubbed into one piece; photos that leave a group keep
 * what was typed for them. Returns the whole review so the page can redraw.
 *
 * @route POST /partners/album-reviews/:token/cards
 */
export const POST = async (
  req: MedusaRequest<PartnerSaveAlbumReviewCardReq> & { params: { token: string } },
  res: MedusaResponse
) => {
  const link = await findAlbumReviewLink(req.scope, req.params.token)
  if (!isAlbumReviewUsable(link, new Date())) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This link has expired")
  }
  const data = await saveAlbumReviewCard(req.scope, link, req.validatedBody as any)
  res.json({
    review: {
      label: link.label,
      usable: true,
      expires_at: link.expires_at,
      folder_name: data.folder.name,
      kind: albumReviewKind(link),
    },
    ...data,
  })
}
