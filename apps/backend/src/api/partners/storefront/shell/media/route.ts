import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import fs from "fs"

import { ensureStoreMediaFolder, readStoreRefs } from "../../../../../lib/storefront-shell-store"
import { uploadAndOrganizeMediaWorkflow } from "../../../../../workflows/media/upload-and-organize-media"
import { getPartnerWebsite } from "../../helpers"
import { pageOf } from "../respond"

const ALLOWED_MIME = /^image\/(jpeg|jpg|png|webp|gif)$/i
const MAX_FILES = 10

/**
 * GET /partners/storefront/shell/media
 * The calling partner's own images: what they uploaded for their store, their
 * capability photos, and their products' images. The only images a block may
 * use (by `url`, exactly as given here).
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await getPartnerWebsite(req.auth_context, req.scope)
  const { limit, offset, search } = pageOf(req)
  const { media } = await readStoreRefs(req.scope, partner.id)
  const source = (req.query as any)?.source
  let found = source === "library" || source === "product" ? media.filter((m) => m.source === source) : media
  if (search) found = found.filter((m) => `${m.name ?? ""} ${m.url}`.toLowerCase().includes(search))
  res.json({ media: found.slice(offset, offset + limit), count: found.length, limit, offset })
}

/**
 * POST /partners/storefront/shell/media   (multipart, field `files`)
 *
 * Upload images into the partner's own store media folder AND record them, so
 * they are listed by the GET above and can be used in a block. The plain
 * partner upload route stores the file but records nothing, which is why a
 * logo uploaded there could never be found again.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const { partner } = await getPartnerWebsite(req.auth_context, req.scope)

  const uploaded: Express.Multer.File[] = Array.isArray(req.files)
    ? (req.files as Express.Multer.File[])
    : (req as any).file
      ? [(req as any).file as Express.Multer.File]
      : []
  const cleanup = () => {
    for (const file of uploaded) {
      const p = (file as any).path
      if (typeof p === "string") {
        fs.promises.unlink(p).catch((e) => logger?.debug?.(`[storefront/shell/media] temp cleanup failed: ${e?.message}`))
      }
    }
  }

  try {
    if (!uploaded.length) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "No files were uploaded")
    }
    if (uploaded.length > MAX_FILES) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `Too many files in one request (max ${MAX_FILES}).`)
    }
    const rejected = uploaded.filter((f) => !ALLOWED_MIME.test(f.mimetype || ""))
    if (rejected.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Only JPEG, PNG, WebP or GIF images can be used in a store. Rejected: ${rejected
          .map((f) => `${f.originalname} (${f.mimetype || "unknown type"})`)
          .join(", ")}`
      )
    }

    const folderId = await ensureStoreMediaFolder(req.scope, { id: partner.id, name: partner.name })
    const files = uploaded.map((file) => {
      const buf = (file as any).buffer
      const path = (file as any).path
      const content = Buffer.isBuffer(buf)
        ? buf.toString("base64")
        : typeof path === "string"
          ? fs.readFileSync(path).toString("base64")
          : ""
      return {
        filename: file.originalname,
        mimeType: file.mimetype,
        content,
        ...(typeof path === "string" ? { _tempPath: path } : {}),
      } as any
    })

    const { result } = await uploadAndOrganizeMediaWorkflow(req.scope).run({
      input: {
        files,
        existingFolderId: folderId,
        metadata: { source: "partner_store_media", uploaded_by_partner_id: partner.id },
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
    res.status(201).json({ media })
  } finally {
    cleanup()
  }
}
