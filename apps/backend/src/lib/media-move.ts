import { MedusaError } from "@medusajs/framework/utils"

import { MEDIA_MODULE } from "../modules/media"

/**
 * Move media files from whatever folder they are in INTO one folder.
 *
 * Only the file's folder link changes. The stored file (`file_path`, the URL
 * every product image and review page points at) is not touched, and nothing
 * keyed by the media file moves or breaks: textile analyses hang off the media
 * file id through a module link, album memberships and comments off the file.
 * `media_file.folder_path` is a column nothing writes (it is "/" on every row),
 * so there is no denormalised path to keep in step.
 *
 * Album review links read their folder LIVE, so a move changes what any open
 * link on either folder shows. Answers a partner already saved for a moved
 * photo stay on the old link's rows but are no longer shown there; the count
 * comes back as `review_answers_on_moved` so nobody learns that later.
 */

export type MoveFile = { id: string; folder_id: string | null }

export type MoveFrom = { folder_id: string | null; name: string | null; count: number }

const listed = (ids: string[]) => ids.slice(0, 10).join(", ") + (ids.length > 10 ? ` and ${ids.length - 10} more` : "")

/**
 * PURE: check a move and say where the files come from. Refuses rather than
 * skips: an id that does not exist, a file already in the target, and (with
 * `fromFolderId`) a file that is not in the folder the caller said it was in.
 */
export function planMediaMove(input: {
  target_folder_id: string
  media_ids: string[]
  from_folder_id?: string | null
  /** The files found for `media_ids`. */
  files: MoveFile[]
  folder_names?: Map<string, string | null>
}): { ids: string[]; from: MoveFrom[] } {
  const ids = [...new Set((input.media_ids ?? []).map((s) => String(s).trim()).filter(Boolean))]
  if (!ids.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Name at least one media file to move")
  }
  if (input.from_folder_id && input.from_folder_id === input.target_folder_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The files are already in that folder: from and to are the same folder")
  }
  const byId = new Map(input.files.map((f) => [f.id, f]))
  const missing = ids.filter((id) => !byId.has(id))
  if (missing.length) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Media file not found: ${listed(missing)}. Nothing was moved.`)
  }
  if (input.from_folder_id) {
    const elsewhere = ids.filter((id) => (byId.get(id)!.folder_id ?? null) !== input.from_folder_id)
    if (elsewhere.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Not in folder ${input.from_folder_id}: ${listed(elsewhere)}. Nothing was moved.`
      )
    }
  }
  const already = ids.filter((id) => byId.get(id)!.folder_id === input.target_folder_id)
  if (already.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Already in the target folder: ${listed(already)}. Nothing was moved.`
    )
  }
  const counts = new Map<string | null, number>()
  for (const id of ids) {
    const k = byId.get(id)!.folder_id ?? null
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const from = [...counts.entries()].map(([folder_id, count]) => ({
    folder_id,
    name: folder_id ? input.folder_names?.get(folder_id) ?? null : null,
    count,
  }))
  return { ids, from }
}

export async function moveMediaToFolder(
  scope: any,
  input: { folder_id: string; media_ids: string[]; from_folder_id?: string | null; preview?: boolean }
) {
  const media: any = scope.resolve(MEDIA_MODULE)
  const target = await media.retrieveFolder(input.folder_id).catch(() => null)
  if (!target) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Folder ${input.folder_id} not found`)
  }
  if (input.from_folder_id && input.from_folder_id !== input.folder_id) {
    const source = await media.retrieveFolder(input.from_folder_id).catch(() => null)
    if (!source) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Folder ${input.from_folder_id} not found`)
    }
  }

  const wanted = [...new Set(input.media_ids)]
  const files: any[] = await media.listMediaFiles(
    { id: wanted },
    { select: ["id", "folder_id"], take: wanted.length }
  )
  const sourceIds = [...new Set(files.map((f) => f.folder_id).filter(Boolean))] as string[]
  const sources: any[] = sourceIds.length
    ? await media.listFolders({ id: sourceIds }, { select: ["id", "name"], take: sourceIds.length })
    : []
  const { ids, from } = planMediaMove({
    target_folder_id: target.id,
    media_ids: input.media_ids,
    from_folder_id: input.from_folder_id ?? null,
    files: files.map((f) => ({ id: f.id, folder_id: f.folder_id ?? null })),
    folder_names: new Map(sources.map((s) => [s.id, s.name ?? null])),
  })

  // Answers a partner saved for these photos on a review link of the folder
  // they are leaving: kept, but no longer shown on that link.
  const answers: any[] = await media.listAlbumReviewAnswers(
    { media_file_id: ids },
    { select: ["id"], take: 5000 }
  )

  const preview = input.preview === true
  if (!preview) {
    // One call = one transaction in the module service: all of them or none.
    await media.updateMediaFiles(ids.map((id) => ({ id, folder_id: target.id })))
  }
  const [, inTarget] = await media.listAndCountMediaFiles({ folder_id: target.id }, { select: ["id"], take: 1 })

  return {
    preview,
    moved: ids.length,
    folder: { id: target.id, name: target.name ?? null, files: preview ? inTarget + ids.length : inTarget },
    from,
    review_answers_on_moved: answers.length,
  }
}
