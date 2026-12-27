/**
 * @route GET  /partners/media-folders — the partner's own folders (flat; `parent_folder_id` for the tree)
 * @route POST /partners/media-folders — make a folder (optionally inside one of the partner's folders)
 * @scope partner (#3062 slice 5)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { randomBytes } from "crypto"
import { MEDIA_MODULE } from "../../../modules/media"
import { partnerFolderSlug, requireMediaPartner, retrieveOwnFolder } from "../../../lib/partner-media"
import { PartnerMediaFolderCreate } from "../media/validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const [folders, count] = await svc.listAndCountFolders(
    { partner_id: partner.id },
    { order: { path: "ASC" }, take: 500 }
  )
  res.json({ folders, count })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const body = PartnerMediaFolderCreate.parse((req as any).validatedBody ?? req.body)
  const parent = body.parent_folder_id ? await retrieveOwnFolder(req.scope, partner.id, body.parent_folder_id) : null
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const segment = body.name.trim().replace(/\//g, "-")
  const folder = await svc.createFolders({
    partner_id: partner.id,
    name: body.name.trim(),
    description: body.description ?? null,
    slug: partnerFolderSlug(partner.id, body.name, randomBytes(3).toString("hex")),
    path: `${parent?.path && parent.path !== "/" ? parent.path : ""}/${segment}`,
    level: parent ? Number(parent.level ?? 0) + 1 : 0,
    parent_folder_id: parent?.id ?? null,
    is_public: false,
  })
  res.status(201).json({ folder })
}
