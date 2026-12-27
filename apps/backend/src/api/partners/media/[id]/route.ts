/**
 * @route GET    /partners/media/:id — one of the partner's files, with where it is used
 * @route POST   /partners/media/:id — edit title, description, alt text, caption, tags
 * @route DELETE /partners/media/:id — delete; refused while attached (detach first)
 * @scope partner — another partner's or JYT's file answers 404
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEDIA_MODULE } from "../../../../modules/media"
import { liveAttachments, requireMediaPartner, retrieveOwnMediaFile } from "../../../../lib/partner-media"
import { PartnerMediaUpdate } from "../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const media_file = await retrieveOwnMediaFile(req.scope, partner.id, req.params.id)
  const attachments = await liveAttachments(req.scope, partner.id, media_file.id)
  res.json({ media_file, attachments })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerMediaUpdate>, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const file = await retrieveOwnMediaFile(req.scope, partner.id, req.params.id)
  const body = PartnerMediaUpdate.parse(req.validatedBody ?? req.body)
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const media_file = await svc.updateMediaFiles({ id: file.id, ...body })
  res.json({ media_file })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const file = await retrieveOwnMediaFile(req.scope, partner.id, req.params.id)
  const attachments = await liveAttachments(req.scope, partner.id, file.id)
  if (attachments.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This file is still used on ${attachments.length} record(s). Detach it first.`
    )
  }
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  await svc.softDeleteMediaFiles(file.id)
  res.json({ id: file.id, object: "media_file", deleted: true })
}
