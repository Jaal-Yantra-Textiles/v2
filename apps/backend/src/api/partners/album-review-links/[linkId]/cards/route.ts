import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { MedusaError } from "@medusajs/framework/utils"

import {
  albumReviewHeader,
  findPartnerAlbumReviewLink,
  isAlbumReviewUsable,
  saveAlbumReviewCard,
} from "../../../../../lib/album-review"
import { PartnerSaveAlbumReviewCardReq } from "../../../album-reviews/[token]/validators"
import { getPartnerFromAuthContext } from "../../../helpers"

/**
 * Save one card from the partner apps (#2909 S2). Same rules and body as the
 * token route (`POST /partners/album-reviews/:token/cards`).
 *
 * @route POST /partners/album-review-links/:linkId/cards
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerSaveAlbumReviewCardReq> & { params: { linkId: string } },
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    return res.status(401).json({ message: "Partner authentication required" })
  }
  const link = await findPartnerAlbumReviewLink(req.scope, partner.id, req.params.linkId)
  if (!isAlbumReviewUsable(link, new Date())) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This link has expired")
  }
  const data = await saveAlbumReviewCard(req.scope, link, req.validatedBody as any)
  res.json({ review: albumReviewHeader(link, data.folder.name), ...data })
}
