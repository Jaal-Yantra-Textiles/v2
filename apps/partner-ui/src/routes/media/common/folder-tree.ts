import type { MediaFolder } from "../../../hooks/api/partner-media"

/** Folders from the top down to this one, for the path above the grid. */
export const folderTrail = (folders: MediaFolder[], id: string | null | undefined): MediaFolder[] => {
  const byId = new Map(folders.map((f) => [f.id, f]))
  const trail: MediaFolder[] = []
  for (let f = id ? byId.get(id) : undefined; f && !trail.includes(f); f = byId.get(f.parent_folder_id ?? "")) {
    trail.unshift(f)
  }
  return trail
}

/** "Tops › December", so two folders called December can be told apart. */
export const folderLabel = (folders: MediaFolder[], id: string) =>
  folderTrail(folders, id)
    .map((f) => f.name)
    .join(" › ")

/** Where a folder may go: anywhere but into itself or a folder inside it. */
export const folderDestinations = (folders: MediaFolder[], movingId?: string) =>
  folders
    .filter((f) => !movingId || !folderTrail(folders, f.id).some((up) => up.id === movingId))
    .map((f) => ({ value: f.id, label: folderLabel(folders, f.id) }))
    .sort((a, b) => a.label.localeCompare(b.label))
