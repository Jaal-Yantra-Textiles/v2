/**
 * @route POST /admin/courier-bookings/:id/cancel
 * @scope admin
 *
 * This parcel will not go. The shipment is cancelled, the partner is told, and
 * what they were charged is given back once. India Post itself is not called:
 * take the parcel out of the cart, or cancel it there, by hand.
 *
 * Body: { reason? }
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { actorEmail } from "../../../../../lib/actor-email"
import { staffCourierBooking } from "../../../../../lib/courier-booking/rules"
import { cancelByStaff } from "../../../../../lib/courier-booking/settle"

export const POST = async (req: AuthenticatedMedusaRequest<{ reason?: string }>, res: MedusaResponse) => {
  const reason =
    String((req.body as any)?.reason ?? "")
      .trim()
      .slice(0, 500) || undefined
  const booking = await cancelByStaff(req.scope, {
    bookingId: req.params.id,
    reason,
    actingEmail: await actorEmail(req),
  })
  res.json({ courier_booking: staffCourierBooking(booking) })
}
