/**
 * @route POST /admin/courier-bookings/:id/approve
 * @scope admin
 *
 * Let a parcel be booked through India Post's own API. Final: it spends JYT's
 * contract straight away and India Post offers no way to cancel it. The
 * partner is told, and charged when it is their parcel, once it is booked.
 *
 * Body: { cost_bearer? } ("jyt" | "partner", needed when the records do not say).
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { actorEmail } from "../../../../../lib/actor-email"
import { approveCourierBooking } from "../../../../../lib/courier-booking/book"
import { staffCourierBooking, type CostBearer } from "../../../../../lib/courier-booking/rules"

const ApproveSchema = z.object({ cost_bearer: z.enum(["jyt", "partner"]).optional() })

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = ApproveSchema.safeParse(req.body ?? {})
  if (!body.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, 'cost_bearer must be "jyt" or "partner".')
  }
  const booking = await approveCourierBooking(req.scope, {
    bookingId: req.params.id,
    costBearer: body.data.cost_bearer as CostBearer | undefined,
    actingEmail: (await actorEmail(req)) ?? req.auth_context.actor_id,
  })
  res.status(202).json({ courier_booking: staffCourierBooking(booking) })
}
