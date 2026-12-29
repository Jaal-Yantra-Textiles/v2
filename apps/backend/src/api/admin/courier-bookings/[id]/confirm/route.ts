/**
 * @route POST /admin/courier-bookings/:id/confirm
 * @scope admin
 *
 * A person finished this parcel on India Post's site. The partner is told to
 * print, pack and hand it over, and charged when it is their own parcel. A
 * repeat charges nothing again.
 *
 * JSON or multipart/form-data: awb?, price? (rupees), cost_bearer? ("jyt" |
 * "partner", needed when the records do not say), tracking_url?, notes?, and
 * the label PDF in `files`.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { actorEmail } from "../../../../../lib/actor-email"
import { staffCourierBooking } from "../../../../../lib/courier-booking/rules"
import { confirmCourierBooking } from "../../../../../lib/courier-booking/settle"
import { courierBookingById } from "../../../../../lib/courier-booking/store"
import { uploadedLabelUrl } from "../../../../../workflows/inventory_orders/lib/store-label-pdf"

/** A form sends an empty box as "". */
const blank = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((v) => (v === "" ? undefined : v), schema.optional())

const ConfirmSchema = z.object({
  awb: blank(z.string().trim().max(40)),
  price: blank(z.coerce.number().positive().max(100_000)),
  cost_bearer: blank(z.enum(["jyt", "partner"])),
  tracking_url: blank(z.string().trim().url()),
  notes: blank(z.string().trim().max(500)),
})

export const POST = async (
  req: AuthenticatedMedusaRequest & { files?: Express.Multer.File[] },
  res: MedusaResponse
) => {
  const parsed = ConfirmSchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
    )
  }
  const body = parsed.data as {
    awb?: string
    price?: number
    cost_bearer?: "jyt" | "partner"
    tracking_url?: string
    notes?: string
  }
  const booking = await courierBookingById(req.scope, req.params.id)
  const result = await confirmCourierBooking(req.scope, {
    bookingId: booking.id,
    awb: body.awb,
    price: body.price,
    costBearer: body.cost_bearer,
    trackingUrl: body.tracking_url,
    notes: body.notes,
    labelUrl: await uploadedLabelUrl(req.scope, body.awb || booking.article_number || booking.id, req.files as any),
    actingEmail: await actorEmail(req),
  })
  res.json({ courier_booking: staffCourierBooking(result.booking), already_confirmed: result.already })
}
