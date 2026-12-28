/**
 * Put images into a partner's own store media folder AND record them, so the
 * store's media list returns them and a block may use them (#3033).
 *
 * Used by the staff routes. The partner's own upload route does the same in
 * its handler.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { uploadAndOrganizeMediaWorkflow } from "../../workflows/media/upload-and-organize-media"
import { assertStoreImages } from "./store-media-rules"
import { ensureStoreMediaFolder, type StoreMedia } from "./store-refs"

export * from "./store-media-rules"

export type StoreMediaFile = {
  filename: string
  mimeType: string
  /** base64 */
  content: string
  _tempPath?: string
}

export async function uploadStoreMedia(
  container: MedusaContainer,
  partner: { id: string; name?: string | null },
  files: StoreMediaFile[],
  metadata: Record<string, unknown>
): Promise<StoreMedia[]> {
  assertStoreImages(files)
  const folderId = await ensureStoreMediaFolder(container, { id: partner.id, name: partner.name })
  const { result } = await uploadAndOrganizeMediaWorkflow(container).run({
    input: {
      files: files as any,
      existingFolderId: folderId,
      metadata: { source: "partner_store_media", ...metadata },
      partnerId: partner.id,
    },
  })
  const media = ((result as any)?.mediaFiles ?? []).map((m: any) => ({
    url: m.file_path,
    name: m.title ?? m.original_name ?? m.file_name ?? null,
    alt: m.alt_text ?? null,
    width: m.width ?? null,
    height: m.height ?? null,
    source: "library" as const,
  }))
  if (!media.length || media.some((m: any) => !m.url)) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "The image was stored but no address came back for it, so it cannot be used yet. Please try again."
    )
  }
  return media
}
