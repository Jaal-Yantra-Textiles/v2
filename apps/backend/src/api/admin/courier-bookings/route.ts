/**
 * @route GET /admin/courier-bookings
 * @scope admin
 *
 * India Post parcels waiting for a person at JYT, oldest first.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { staffCourierBooking, type CourierBookingRow } from "../../../lib/courier-booking/rules"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const [rows, count] = await (req.scope.resolve(FULLFILLED_ORDERS_MODULE) as any).listAndCountCourierBookings(
    { status: ["needs_approval", "queued", "booking", "awaiting_confirmation", "unclear", "not_booked"] },
    { order: { created_at: "ASC" }, take: 100 }
  )
  res.json({
    count,
    courier_bookings: rows.map((b: CourierBookingRow) => ({
      ...staffCourierBooking(b),
      partner_id: b.partner_id,
      inventory_order_id: b.inventory_order_id,
      production_run_id: b.production_run_id,
      goods_transfer_id: b.goods_transfer_id,
      created_at: b.created_at,
    })),
  })
}
