/**
 * @route GET  /partners/media — the partner's media library (#3062 slice 5)
 * @route POST /partners/media — file a finished upload into the library
 * @scope partner — only the caller's own files, ever (typed `partner_id`)
 *
 * Same idea as `GET /admin/medias`, scoped to one partner. On a dedicated
 * store the same routes serve its one partner.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEDIA_MODULE } from "../../../modules/media"
import {
  fileTypeFromMime,
  parseAttachedTo,
  partnerMediaFilters,
  requireMediaPartner,
  retrieveOwnFolder,
} from "../../../lib/partner-media"
import { PartnerMediaCreate, PartnerMediaListQuery } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const parsed = PartnerMediaListQuery.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join(", "))
  }
  const q = parsed.data
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const filters = partnerMediaFilters(partner.id, q)

  if (q.attached_to) {
    const target = parseAttachedTo(q.attached_to)
    if (!target) throw new MedusaError(MedusaError.Types.INVALID_DATA, "attached_to must be design:<id>, production_run:<id> or product:<id>")
    const atts = await svc.listMediaAttachments({ partner_id: partner.id, ...target })
    filters.id = atts.map((a: any) => a.media_file_id)
    if (!filters.id.length) return res.json({ media_files: [], count: 0, offset: q.offset, limit: q.limit })
  }

  const [media_files, count] = await svc.listAndCountMediaFiles(filters, {
    skip: q.offset,
    take: q.limit,
    order: { created_at: "DESC" },
  })
  res.json({ media_files, count, offset: q.offset, limit: q.limit })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerMediaCreate>, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const body = PartnerMediaCreate.parse(req.validatedBody ?? req.body)
  if (body.folder_id) await retrieveOwnFolder(req.scope, partner.id, body.folder_id)

  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const name = body.name
  const ext = (name.includes(".") ? name.split(".").pop() : "") || ""
  const media_file = await svc.createMediaFiles({
    partner_id: partner.id,
    file_name: name,
    original_name: name,
    file_path: body.url,
    file_size: body.size,
    file_type: fileTypeFromMime(body.mime_type),
    mime_type: body.mime_type,
    extension: ext.toLowerCase(),
    width: body.width ?? null,
    height: body.height ?? null,
    title: body.title ?? null,
    description: body.description ?? null,
    alt_text: body.alt_text ?? null,
    caption: body.caption ?? null,
    tags: body.tags ?? null,
    folder_id: body.folder_id ?? null,
    is_public: true,
  })
  res.status(201).json({ media_file })
}
