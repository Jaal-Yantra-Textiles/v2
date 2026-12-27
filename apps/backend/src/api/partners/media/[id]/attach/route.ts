/**
 * @route POST /partners/media/:id/attach — show this file on a design, production run or product
 * @scope partner — the file must be the caller's, and the target one it may change:
 *   design = owner or assigned partner; run = the run's partner, while open;
 *   product = sold in the caller's store (`store_id` required).
 * Writes the attachment row and the target's media in one workflow (undo on failure).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { assertAttachTarget, mediaUrl, requireMediaPartner, retrieveOwnMediaFile } from "../../../../../lib/partner-media"
import { partnerMediaAttachWorkflow } from "../../../../../workflows/media/partner-media-attachment"
import { PartnerMediaAttach } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<PartnerMediaAttach>, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const file = await retrieveOwnMediaFile(req.scope, partner.id, req.params.id)
  const body = PartnerMediaAttach.parse(req.validatedBody ?? req.body)
  const resolved = await assertAttachTarget(req.scope, partner.id, req.auth_context, body)
  const { result } = await partnerMediaAttachWorkflow(req.scope).run({
    input: {
      partner_id: partner.id,
      media_file_id: file.id,
      url: mediaUrl(file),
      target_type: body.target_type,
      target_id: body.target_id,
      is_thumbnail: body.is_thumbnail,
      ...resolved,
    },
  })
  res.status(result.created ? 201 : 200).json({ attachment: result.attachment, created: result.created })
}
