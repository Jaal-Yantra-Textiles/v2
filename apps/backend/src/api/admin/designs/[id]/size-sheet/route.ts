/**
 * GET /admin/designs/:id/size-sheet — the design's size sheet as a PDF.
 *
 * One page a maker can cut from: measurements for every size, colour, cloth,
 * making notes and up to four reference photos. Read-only: no status change,
 * no event, nothing sent.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { fetchSizeSheetPhotos, gatherDesignSizeSheet } from "../../../../../lib/size-sheet/gather-size-sheet"
import { renderSizeSheetPdf } from "../../../../../lib/size-sheet/render-size-sheet"
import { sizeSheetFileName } from "../../../../../lib/size-sheet/size-sheet-model"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const model = await gatherDesignSizeSheet(req.scope, req.params.id)
  const pdf = await renderSizeSheetPdf(model, await fetchSizeSheetPhotos(model.photo_urls))

  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `inline; filename="${sizeSheetFileName(model.title)}"`)
  res.end(Buffer.from(pdf))
}
