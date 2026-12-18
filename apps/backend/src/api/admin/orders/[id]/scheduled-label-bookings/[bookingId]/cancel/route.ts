import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { VISUAL_FLOWS_MODULE } from "../../../../../../../modules/visual_flows"
import {
  isScheduledLabelBookingFor,
  toScheduledLabelBookingView,
} from "../../../../../../../workflows/orders/scheduled-label-booking-flow"

/**
 * POST /admin/orders/:id/scheduled-label-bookings/:bookingId/cancel (#2900)
 *
 * Call off a courier booking that has NOT run yet: the flow is switched off and
 * marked cancelled. Books nothing and voids nothing. Once it has run, there is
 * nothing to cancel here: a booked waybill is voided with cancel_order_shipment.
 */
export const POST = async (req: MedusaRequest<{ reason?: string | null }>, res: MedusaResponse) => {
  const { id: orderId, bookingId } = req.params
  const flows: any = req.scope.resolve(VISUAL_FLOWS_MODULE)

  const flow = await flows.retrieveVisualFlow(bookingId).catch(() => null)
  if (!flow || !isScheduledLabelBookingFor(flow, orderId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `No scheduled courier booking ${bookingId} on order ${orderId}`
    )
  }
  const view = toScheduledLabelBookingView(flow)
  if (view.state === "cancelled") {
    return res.json({ scheduled_label_booking: view })
  }
  if (view.state !== "scheduled") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Booking ${bookingId} already ran (${view.state}). To undo a booked waybill use cancel_order_shipment.`
    )
  }

  const metadata = flow.metadata || {}
  await flows.updateVisualFlows({
    id: bookingId,
    status: "inactive",
    metadata: {
      ...metadata,
      schedule: {
        ...(metadata.schedule || {}),
        cancelled_at: new Date().toISOString(),
        cancel_reason: req.validatedBody?.reason ?? null,
      },
    },
  })

  const fresh = await flows.retrieveVisualFlow(bookingId)
  res.json({ scheduled_label_booking: toScheduledLabelBookingView(fresh) })
}
