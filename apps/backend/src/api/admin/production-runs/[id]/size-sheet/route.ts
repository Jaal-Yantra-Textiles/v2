/**
 * GET /admin/production-runs/:id/size-sheet — the size sheet for ONE run.
 *
 * Only the sizes this run makes, with the pieces of each, the cloth issued to
 * it and the maker's name: the page to hand (or forward) to the maker. Built
 * from the run's own snapshot of the sizes. Read-only.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { fetchSizeSheetPhotos, gatherRunSizeSheet } from "../../../../../lib/size-sheet/gather-size-sheet"
import { renderSizeSheetPdf } from "../../../../../lib/size-sheet/render-size-sheet"
import { sizeSheetFileName } from "../../../../../lib/size-sheet/size-sheet-model"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const model = await gatherRunSizeSheet(req.scope, req.params.id)
  const pdf = await renderSizeSheetPdf(model, await fetchSizeSheetPhotos(model.photo_urls))

  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `inline; filename="${sizeSheetFileName(model.title)}"`)
  res.end(Buffer.from(pdf))
}
