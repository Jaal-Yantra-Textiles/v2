import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  STORE_MEDIA_MAX_BYTES,
  STORE_MEDIA_MIME,
  importedFileName,
  uploadStoreMedia,
} from "../../../../../../../../lib/storefront-shell-store/upload-store-media"
import { UnsafeUrlError, safeFetch } from "../../../../../../../../lib/website-scan/safe-fetch"
import { adminPartnerWebsite } from "../../helpers"
import type { AdminImportShellMediaBody } from "../../validators"

/**
 * POST /admin/partners/:id/storefront/shell/media/import   { url, name? }
 *
 * The same as the upload beside it, for a caller that has an address and not
 * a file (the staff MCP tool). The picture is fetched once, copied into the
 * partner's store media, and from then on served from our own storage.
 *
 * The address is staff-typed, so it goes through the guarded fetch: public
 * hosts only, every redirect re-checked, 10 MB at most, and it must come back
 * as a web image.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminImportShellMediaBody>, res: MedusaResponse) => {
  const { url, name } = req.validatedBody
  const { partner } = await adminPartnerWebsite(req.params.id, req.scope)

  let fetched
  try {
    fetched = await safeFetch(url, {
      maxBytes: STORE_MEDIA_MAX_BYTES,
      accept: "image/jpeg,image/png,image/webp,image/gif",
      userAgent: "JYT-StoreMedia/1.0 (+https://jaalyantra.com; copies one picture a staff member chose)",
    })
  } catch (e: any) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      e instanceof UnsafeUrlError
        ? `That address cannot be read: ${e.message}`
        : `The picture could not be fetched (${e?.message || "no answer"}). Check the address opens a picture in a browser.`
    )
  }
  if (fetched.status < 200 || fetched.status >= 300) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `The address answered ${fetched.status}, not a picture.`)
  }
  const mimeType = (fetched.contentType || "").split(";")[0].trim().toLowerCase()
  if (!STORE_MEDIA_MIME.test(mimeType)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Only JPEG, PNG, WebP or GIF images can be used in a store. That address returned ${mimeType || "an unknown type"}.`
    )
  }
  if (!fetched.body.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "The address returned an empty file.")
  }

  const media = await uploadStoreMedia(
    req.scope,
    partner,
    [{ filename: importedFileName(fetched.url, mimeType, name), mimeType, content: fetched.body.toString("base64") }],
    {
      uploaded_by: "admin",
      uploaded_by_admin_id: req.auth_context?.actor_id ?? null,
      uploaded_for_partner_id: partner.id,
      imported_from: fetched.url.slice(0, 500),
    }
  )
  res.status(201).json({ media })
}
