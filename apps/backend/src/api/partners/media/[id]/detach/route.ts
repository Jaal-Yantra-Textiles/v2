/**
 * @route POST /partners/media/:id/detach — take this file off a design, run or product
 * @scope partner — only the caller's own attachments
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEDIA_MODULE } from "../../../../../modules/media"
import { requireMediaPartner, retrieveOwnMediaFile } from "../../../../../lib/partner-media"
import { partnerMediaDetachWorkflow } from "../../../../../workflows/media/partner-media-attachment"
import { PartnerMediaDetach } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const file = await retrieveOwnMediaFile(req.scope, partner.id, req.params.id)
  const body = PartnerMediaDetach.parse((req as any).validatedBody ?? req.body)
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const [att] = await svc.listMediaAttachments(
    { media_file_id: file.id, partner_id: partner.id, target_type: body.target_type, target_id: body.target_id },
    { take: 1 }
  )
  if (!att) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This file is not attached there")
  await partnerMediaDetachWorkflow(req.scope).run({ input: { attachment_id: att.id } })
  res.json({ id: att.id, object: "media_attachment", deleted: true })
}
