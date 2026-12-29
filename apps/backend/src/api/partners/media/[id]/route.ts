/**
 * @route GET    /partners/media/:id — one of the partner's files, with where it is used (`uses`)
 * @route POST   /partners/media/:id — edit title, description, alt text, caption, tags
 * @route DELETE /partners/media/:id — delete; refused while attached (detach first),
 *        and while the partner's designs, products or store show it, unless
 *        `?even_if_used=true` (#3116)
 * @scope partner — another partner's or JYT's file answers 404
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEDIA_MODULE } from "../../../../modules/media"
import { liveAttachments, requireMediaPartner, retrieveOwnMediaFile } from "../../../../lib/partner-media"
import { describeUses, mediaFileUses } from "../../../../lib/partner-media-uses"
import { PartnerMediaUpdate } from "../validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const media_file = await retrieveOwnMediaFile(req.scope, partner.id, req.params.id)
  const [attachments, uses] = await Promise.all([
    liveAttachments(req.scope, partner.id, media_file.id),
    mediaFileUses(req.scope, req.auth_context, partner.id, media_file),
  ])
  res.json({ media_file, attachments, uses })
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
  const uses = await mediaFileUses(req.scope, req.auth_context, partner.id, file)
  const attached = uses.filter((u) => u.attached)
  if (attached.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This file is still used on ${describeUses(attached)}. Detach it first.`
    )
  }
  // Not put there by the library, so there is nothing to detach. Deleting only
  // drops the library entry (the stored file stays, so those pages keep
  // showing it), but the partner has to know before, not after.
  if (uses.length && req.query.even_if_used !== "true") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This file is still shown on ${describeUses(uses)}. Deleting it takes it out of your library only: it stays on show there. Send even_if_used=true to delete it anyway.`
    )
  }
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  await svc.softDeleteMediaFiles(file.id)
  res.json({ id: file.id, object: "media_file", deleted: true })
}
