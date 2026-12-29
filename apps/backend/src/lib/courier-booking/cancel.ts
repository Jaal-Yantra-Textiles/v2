import { MedusaError } from "@medusajs/framework/utils"

import { moveBalance, tellPartner } from "./effects"
import type { CourierBookingRow } from "./rules"
import { courierBookingById, courierBookingsOf, moveCourierBooking, withCourierBookingLock } from "./store"

/**
 * Cancel the booking and give back what it cost the partner. A repeat gives
 * nothing back twice. Refused while the booker is on it: it may be putting the
 * parcel in the cart right now, and nobody would know to take it out.
 */
export const cancelCourierBooking = (
  container: any,
  bookingId: string,
  actingEmail?: string
): Promise<CourierBookingRow> =>
  withCourierBookingLock(container, bookingId, async () => {
    let booking = await courierBookingById(container, bookingId)
    const already = booking.status === "cancelled"
    if (!already) {
      const cancelled = await moveCourierBooking(
        container,
        bookingId,
        ["queued", "awaiting_confirmation", "unclear", "not_booked", "confirmed"],
        { status: "cancelled", cancelled_at: new Date(), cancelled_by: actingEmail ?? null }
      )
      if (!cancelled) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "The bot is still working on this booking. Wait until it has finished, then cancel it."
        )
      }
      booking = cancelled
    }
    await moveBalance(container, booking, "reverse")
    await tellPartner(
      container,
      booking,
      "cancelled",
      "India Post parcel cancelled",
      "JYT cancelled this India Post parcel. Don't send it. You can choose another way to send it."
    )
    return booking
  })

/** Cancel the booking behind a shipment, when it has one. */
export async function cancelCourierBookingOfShipment(container: any, shipmentId: string, actingEmail?: string) {
  const booking = (await courierBookingsOf(container, [shipmentId])).get(shipmentId)
  return booking ? cancelCourierBooking(container, booking.id, actingEmail) : null
}
