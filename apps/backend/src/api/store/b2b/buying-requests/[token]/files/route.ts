import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { storeBuyerFile } from "../../../../../../lib/buyer-files"
import { askOfRequest } from "../../../../../../lib/price-asks/buyer"
import { buyerRequestView } from "../../../../../../lib/buying-requests/buyer-view"
import { depositByToken } from "../../../../../../lib/buying-requests/create"
import { callingShop, shopTakesRequests } from "../../../../../../lib/buying-requests/settings"
import { PARTNER_QUOTE_MODULE } from "../../../../../../modules/partner-quote"
import { BRIEF_FILE_MAX_COUNT } from "../../../../../../modules/partner-quote/lib/brief-answers"
import type { StoreBuyingRequestFileType } from "../../validators"

/** No SVG: it can carry script, and nobody photographs in it. */
const REQUEST_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"]

/** POST /store/b2b/buying-requests/:token/files — one reference photo, before the deposit is paid. */
export const POST = async (req: MedusaRequest<StoreBuyingRequestFileType>, res: MedusaResponse) => {
  const shop = await callingShop(req)
  const first = shop ? await depositByToken(req.scope, shop, req.params.token) : null
  if (!shop || !first) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found")
  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)

  // One at a time: the list is read, added to and written back.
  await (req.scope.resolve(Modules.LOCKING) as any).execute(
    `enquiry-files:${first.enquiry.id}`,
    async () => {
      const { deposit, enquiry } = (await depositByToken(req.scope, shop, req.params.token))!
      if (deposit.status !== "awaiting_payment" || deposit.refund_reason || !(await shopTakesRequests(req.scope, shop))) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Photos can only be added before the deposit is paid.")
      }
      const files: any[] = Array.isArray(enquiry.files) ? enquiry.files : []
      if (files.length >= BRIEF_FILE_MAX_COUNT) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Up to ${BRIEF_FILE_MAX_COUNT} photos in one request.`)
      }
      const file = await storeBuyerFile(req.scope, {
        folder: `buying-requests/${enquiry.id}`,
        ...req.validatedBody,
        types: REQUEST_FILE_TYPES,
        allowed: "a photo (JPG, PNG, WebP, GIF) or a PDF",
      })
      await service.updatePartnerQuoteEnquiries({ id: enquiry.id, files: [...files, file] })
    },
    { timeout: 60 }
  )
  const after = (await depositByToken(req.scope, shop, req.params.token))!
  res.status(201).json({ request: buyerRequestView(after.deposit, after.enquiry, await askOfRequest(req.scope, after.enquiry.id, shop.partner.id)) })
}
