/**
 * @route GET    /partners/media-folders/:folderId — a folder with its files and sub-folders
 * @route POST   /partners/media-folders/:folderId — rename, describe, or move into another folder (`parent_folder_id`; null = top level)
 * @route DELETE /partners/media-folders/:folderId — only when empty (no files, no sub-folders)
 * @scope partner — another partner's or JYT's folder answers 404
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { MEDIA_MODULE } from "../../../../modules/media"
import { planFolderChange, requireMediaPartner, retrieveOwnFolder } from "../../../../lib/partner-media"
import { PartnerMediaFolderUpdate } from "../../media/validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const folder = await retrieveOwnFolder(req.scope, partner.id, req.params.folderId)
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const [media_files, children] = await Promise.all([
    svc.listMediaFiles({ partner_id: partner.id, folder_id: folder.id }, { take: 500, order: { created_at: "DESC" } }),
    svc.listFolders({ partner_id: partner.id, parent_folder_id: folder.id }, { take: 500 }),
  ])
  res.json({ folder, media_files, child_folders: children })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const folder = await retrieveOwnFolder(req.scope, partner.id, req.params.folderId)
  const body = PartnerMediaFolderUpdate.parse((req as any).validatedBody ?? req.body)
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const { name, parent_folder_id, ...rest } = body
  if (name !== undefined || parent_folder_id !== undefined) {
    const tree = await svc.listFolders({ partner_id: partner.id }, { take: null })
    const [own, ...inside] = planFolderChange(tree, folder.id, { name, parent_folder_id })
    // One call: the folder and the paths of what is inside it change together.
    await svc.updateFolders([{ ...own, ...rest }, ...inside])
  } else if (Object.keys(rest).length) {
    await svc.updateFolders({ id: folder.id, ...rest })
  }
  res.json({ folder: await retrieveOwnFolder(req.scope, partner.id, folder.id) })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const folder = await retrieveOwnFolder(req.scope, partner.id, req.params.folderId)
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const [files, children] = await Promise.all([
    svc.listMediaFiles({ folder_id: folder.id }, { take: 1 }),
    svc.listFolders({ parent_folder_id: folder.id }, { take: 1 }),
  ])
  if (files.length || children.length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Move or delete what is inside this folder first.")
  }
  await svc.softDeleteFolders(folder.id)
  res.json({ id: folder.id, object: "folder", deleted: true })
}
