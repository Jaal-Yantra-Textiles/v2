import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { importedFileName, uploadStoreMedia } from "../../../../../../../../lib/storefront-shell-store/upload-store-media"
import { decodeStoreImage } from "../../../../../../../../lib/storefront-shell-store/store-media-rules"
import { adminPartnerWebsite } from "../../helpers"
import type { AdminUploadShellMediaBytesBody } from "../../validators"

/**
 * POST /admin/partners/:id/storefront/shell/media/bytes   { name, content_base64 }
 *
 * The upload beside it, for a caller that can send JSON but not a file form
 * (the staff MCP tool). What the picture is comes from its own first bytes,
 * never from the name or a type the caller claims.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminUploadShellMediaBytesBody>, res: MedusaResponse) => {
  const { name, content_base64 } = req.validatedBody
  const { partner } = await adminPartnerWebsite(req.params.id, req.scope)
  const { mimeType, content } = decodeStoreImage(content_base64)
  const media = await uploadStoreMedia(
    req.scope,
    partner,
    [{ filename: importedFileName("", mimeType, name), mimeType, content }],
    {
      uploaded_by: "admin",
      uploaded_by_admin_id: req.auth_context?.actor_id ?? null,
      uploaded_for_partner_id: partner.id,
    }
  )
  res.status(201).json({ media })
}
