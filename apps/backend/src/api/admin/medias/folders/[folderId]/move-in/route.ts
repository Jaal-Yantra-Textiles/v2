import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { moveMediaToFolder } from "../../../../../../lib/media-move"
import { AdminMoveMediaIntoFolderReq } from "./validators"

/**
 * Move media files INTO this folder. Only the folder link changes: the stored
 * file and its URL stay, and so does everything keyed by the file (textile
 * analyses, comments). All or nothing; an unknown id, a file already here, or
 * (with `from_folder_id`) a file that is not in that folder refuses the whole
 * move. `preview: true` answers the same shape and writes nothing.
 *
 * Review links read their folder live, so the photos leave any link on the old
 * folder and appear on any link on this one. Sends nothing to anyone.
 *
 * @route POST /admin/medias/folders/:folderId/move-in
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<AdminMoveMediaIntoFolderReq>,
  res: MedusaResponse
) => {
  const { folderId } = req.params as { folderId: string }
  const body = req.validatedBody
  const out = await moveMediaToFolder(req.scope, {
    folder_id: folderId,
    media_ids: body.media_ids,
    from_folder_id: body.from_folder_id ?? null,
    preview: body.preview === true,
  })
  res.json(out)
}
