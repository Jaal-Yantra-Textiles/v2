/**
 * GET /partners/production-runs/:id/size-sheet — the maker's own copy of the
 * size sheet for a run they were given (as originator or outsourced executor).
 * Someone else's run is a 404, the same as a run that does not exist.
 * Read-only.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { fetchSizeSheetPhotos, gatherRunSizeSheet } from "../../../../../lib/size-sheet/gather-size-sheet"
import { renderSizeSheetPdf } from "../../../../../lib/size-sheet/render-size-sheet"
import { sizeSheetFileName } from "../../../../../lib/size-sheet/size-sheet-model"

export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { id: string } },
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    return res.status(401).json({ error: "Partner authentication required - no actor ID" })
  }
  const model = await gatherRunSizeSheet(req.scope, req.params.id, partnerId)
  const pdf = await renderSizeSheetPdf(model, await fetchSizeSheetPhotos(model.photo_urls))

  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `inline; filename="${sizeSheetFileName(model.title)}"`)
  res.end(Buffer.from(pdf))
}
