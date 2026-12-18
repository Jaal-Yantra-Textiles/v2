import { z } from "@medusajs/framework/zod"

import { SCHEDULABLE_CARRIERS } from "../../../../../workflows/orders/scheduled-label-booking-flow"

const positive = z.coerce.number().positive()

export const scheduleLabelBookingSchema = z.object({
  /** ISO date-time WITH an offset, e.g. "2026-12-19T10:00:00+05:30". */
  book_at: z.string().min(1),
  carrier: z.enum(SCHEDULABLE_CARRIERS),
  /** Required: DTDC has no rate quotes, so the parcel must be stated up front. */
  weight_grams: positive,
  dimensions_cm: z
    .object({ length: positive, width: positive, height: positive })
    .optional()
    .nullable(),
  preferred_courier_id: z.union([z.string(), z.number()]).optional().nullable(),
  note: z.string().max(500).optional().nullable(),
})

export type ScheduleLabelBookingBody = z.infer<typeof scheduleLabelBookingSchema>

export const cancelScheduledLabelBookingSchema = z.object({
  reason: z.string().max(500).optional().nullable(),
})
