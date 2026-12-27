/**
 * @route POST /partners/media/:id/move — into one of the partner's folders, or out (`folder_id: null`)
 * @scope partner — the file AND the folder must be the caller's
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MEDIA_MODULE } from "../../../../../modules/media"
import { requireMediaPartner, retrieveOwnFolder, retrieveOwnMediaFile } from "../../../../../lib/partner-media"
import { PartnerMediaMove } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requireMediaPartner(req)
  const file = await retrieveOwnMediaFile(req.scope, partner.id, req.params.id)
  const { folder_id } = PartnerMediaMove.parse((req as any).validatedBody ?? req.body)
  const folder = folder_id ? await retrieveOwnFolder(req.scope, partner.id, folder_id) : null
  const svc: any = req.scope.resolve(MEDIA_MODULE)
  const media_file = await svc.updateMediaFiles({
    id: file.id,
    folder_id: folder?.id ?? null,
    folder_path: folder?.path ?? "/",
  })
  res.json({ media_file })
}
