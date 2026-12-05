import { toast } from "@medusajs/ui"
import { useCallback, useState } from "react"

import { sdk } from "../../lib/client"

/**
 * Upload files the partner created straight to storage through the partner
 * MEDIA endpoint (`/partners/medias/uploads`: initiate → presigned part URLs →
 * complete), so images AND documents of any size go browser → storage without
 * passing through the API server.
 *
 * Lifted from the shared-folder uploader (same flow, same part concurrency as
 * the admin `use-upload-manager`) so a new surface does not grow a third copy.
 */
export type UploadedMedia = { url: string; key: string; name: string; type: string; size: number }

const MAX_PART_CONCURRENCY = 4

export async function uploadPartnerMedia(
  file: File,
  onProgress?: (pct: number) => void
): Promise<UploadedMedia> {
  const type = file.type || "application/octet-stream"
  const init = await sdk.client.fetch<{ uploadId: string; key: string; partSize: number }>(
    "/partners/medias/uploads/initiate",
    { method: "POST", body: { name: file.name, type, size: file.size } }
  )

  const partSize = init.partSize || 8 * 1024 * 1024
  const totalParts = Math.max(1, Math.ceil(file.size / partSize))
  const parts: { PartNumber: number; ETag: string }[] = []
  let done = 0

  for (let next = 1; next <= totalParts; ) {
    const batch: number[] = []
    for (let j = 0; j < MAX_PART_CONCURRENCY && next <= totalParts; j++, next++) batch.push(next)

    const { urls } = await sdk.client.fetch<{ urls: { partNumber: number; url: string }[] }>(
      "/partners/medias/uploads/parts",
      { method: "POST", body: { uploadId: init.uploadId, key: init.key, partNumbers: batch } }
    )

    await Promise.all(
      urls.map(async ({ partNumber, url }) => {
        const start = (partNumber - 1) * partSize
        const resp = await fetch(url, {
          method: "PUT",
          body: file.slice(start, Math.min(start + partSize, file.size)),
          mode: "cors",
          credentials: "omit",
        })
        if (!resp.ok) throw new Error(`Part ${partNumber} of ${file.name} did not upload`)
        // S3 returns the ETag quoted; complete wants it bare.
        parts.push({ PartNumber: partNumber, ETag: (resp.headers.get("ETag") || "").replace(/"/g, "") })
        done++
        onProgress?.(Math.floor((done / totalParts) * 100))
      })
    )
  }

  const { s3 } = await sdk.client.fetch<{ s3: { location: string; key: string } }>(
    "/partners/medias/uploads/complete",
    {
      method: "POST",
      body: {
        uploadId: init.uploadId,
        key: init.key,
        parts: parts.sort((a, b) => a.PartNumber - b.PartNumber),
        name: file.name,
        type,
        size: file.size,
      },
    }
  )
  return { url: s3.location, key: s3.key, name: file.name, type, size: file.size }
}

/** Upload several files one after another, with a progress toast. */
export const usePartnerMediaUpload = () => {
  const [isUploading, setUploading] = useState(false)

  const upload = useCallback(async (files: File[]): Promise<UploadedMedia[]> => {
    if (!files.length) return []
    setUploading(true)
    const id = toast.loading(`Uploading ${files.length} file${files.length > 1 ? "s" : ""}…`, { duration: Infinity })
    try {
      const out: UploadedMedia[] = []
      for (let i = 0; i < files.length; i++) {
        out.push(
          await uploadPartnerMedia(files[i], (pct) =>
            toast.loading(`Uploading ${files[i].name} (${pct}%) · ${i + 1}/${files.length}`, { id, duration: Infinity })
          )
        )
      }
      return out
    } finally {
      toast.dismiss(id)
      setUploading(false)
    }
  }, [])

  return { upload, isUploading }
}
