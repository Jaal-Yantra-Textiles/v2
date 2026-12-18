import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  renderBrandedLabelForFulfillment,
  storeBrandedLabelForFulfillment,
} from "../../../../../../../workflows/orders/branded-shipping-label"

/**
 * /admin/orders/:id/fulfillments/:fulfillmentId/branded-label
 *
 * Our own shipping label (Jaal Yantra style) for an already-booked shipment:
 * our name, the courier's AWB as the barcode their scanner reads. Printed
 * ALONGSIDE the courier's label. New bookings get one automatically
 * (`data.branded_label_url`); this is the reprint / backfill.
 *
 * GET  → the PDF, inline. Writes nothing.
 * POST → render, store, and record `data.branded_label_url`. No carrier call.
 */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const { bytes, awb } = await renderBrandedLabelForFulfillment(
    req.scope,
    req.params.id,
    req.params.fulfillmentId
  )
  const safe = awb.replace(/[^A-Za-z0-9_-]/g, "")
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `inline; filename="label-jyt-${safe}.pdf"`)
  res.end(Buffer.from(bytes))
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const result = await storeBrandedLabelForFulfillment(
    req.scope,
    req.params.id,
    req.params.fulfillmentId
  )
  res.json(result)
}
