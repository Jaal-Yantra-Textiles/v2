import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import fs from "fs"

import { readStoreRefs } from "../../../../../../../lib/storefront-shell-store"
import { STORE_MEDIA_MAX_BYTES, uploadStoreMedia } from "../../../../../../../lib/storefront-shell-store/upload-store-media"
import { pageOf } from "../../../../../../partners/storefront/shell/respond"
import { adminPartnerWebsite } from "../helpers"

/**
 * GET /admin/partners/:id/storefront/shell/media
 * The images this partner's store may use: its store media, its capability
 * photos and its products' images. Staff twin of the partner's own list.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner } = await adminPartnerWebsite(req.params.id, req.scope)
  const { limit, offset, search } = pageOf(req as any)
  const { media } = await readStoreRefs(req.scope, partner.id)
  const source = (req.query as any)?.source
  let found = source === "library" || source === "product" ? media.filter((m) => m.source === source) : media
  if (search) found = found.filter((m) => `${m.name ?? ""} ${m.url}`.toLowerCase().includes(search))
  res.json({ media: found.slice(offset, offset + limit), count: found.length, limit, offset })
}

/**
 * POST /admin/partners/:id/storefront/shell/media   (multipart, field `files`)
 *
 * Staff put images into a partner's store media, so a banner or logo they set
 * for that partner is a picture the store is allowed to use. Without this a
 * staff change naming a new picture was refused (unknown_media).
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const uploaded: Express.Multer.File[] = Array.isArray(req.files)
    ? (req.files as Express.Multer.File[])
    : (req as any).file
      ? [(req as any).file as Express.Multer.File]
      : []
  try {
    const { partner } = await adminPartnerWebsite(req.params.id, req.scope)
    const tooBig = uploaded.filter((f) => (f.size ?? 0) > STORE_MEDIA_MAX_BYTES)
    if (tooBig.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `A store picture can be 10 MB at most. Too large: ${tooBig.map((f) => f.originalname).join(", ")}`
      )
    }
    const files = uploaded.map((file) => {
      const buf = (file as any).buffer
      const path = (file as any).path
      return {
        filename: file.originalname,
        mimeType: file.mimetype,
        content: Buffer.isBuffer(buf) ? buf.toString("base64") : typeof path === "string" ? fs.readFileSync(path).toString("base64") : "",
        ...(typeof path === "string" ? { _tempPath: path } : {}),
      }
    })
    const media = await uploadStoreMedia(req.scope, partner, files, {
      uploaded_by: "admin",
      uploaded_by_admin_id: req.auth_context?.actor_id ?? null,
      uploaded_for_partner_id: partner.id,
    })
    res.status(201).json({ media })
  } finally {
    for (const file of uploaded) {
      const p = (file as any).path
      if (typeof p === "string") {
        fs.promises.unlink(p).catch((e) => logger?.debug?.(`[admin storefront/shell/media] temp cleanup failed: ${e?.message}`))
      }
    }
  }
}
