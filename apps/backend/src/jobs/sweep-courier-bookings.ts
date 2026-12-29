import type { MedusaContainer } from "@medusajs/framework/types"

import { checkCourierBooking, startCourierBooking } from "../lib/courier-booking/book"
import { waitingCourierBookings } from "../lib/courier-booking/store"
import { networkOnly } from "../lib/instance-profile"

/**
 * India Post bookings the background work lost (a restart, a dropped event).
 * One never handed over is handed over now; one already handed over is only
 * looked up, never asked for again. Without this a partner's money for the day
 * would stay set aside and nobody would be told.
 */
export async function sweepCourierBookings(container: MedusaContainer) {
  const logger = container.resolve("logger")
  for (const booking of await waitingCourierBookings(container, 10)) {
    try {
      await (booking.status === "queued" ? startCourierBooking : checkCourierBooking)(container, booking.id)
    } catch (e: any) {
      logger.error(`[india-post] sweep of ${booking.id} failed: ${e?.message}`)
    }
  }
}

export const config = {
  name: "sweep-courier-bookings",
  schedule: "*/10 * * * *",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(sweepCourierBookings)
