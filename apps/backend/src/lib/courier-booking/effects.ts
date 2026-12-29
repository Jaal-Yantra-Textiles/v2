import { containerMakerOrderDeps, lockKey } from "../jyt-link-maker-orders"
import { createPartnerNotification } from "../notifications/create-partner-notification"
import type { CourierBookingRow } from "./rules"

/** What a confirmed or cancelled booking does outside its own row. */

/* ------------------------------------------------------------- balance */

const chargeRef = (id: string) => `courier_booking:${id}`
const reversalRef = (id: string) => `courier_booking_reversal:${id}`

/**
 * The partner's JYT balance: charged at most once, given back at most once and
 * only when it was charged.
 */
export async function moveBalance(container: any, booking: CourierBookingRow, move: "charge" | "reverse") {
  const partnerId = booking.partner_id
  if (!partnerId) return
  const deps = containerMakerOrderDeps(container)
  await deps.lock(lockKey(partnerId), async () => {
    const [charge] = await deps.entries.list({ partner_id: partnerId, source_ref: chargeRef(booking.id) })
    const common = { partner_id: partnerId, currency_code: "inr", created_by: null }
    if (move === "charge") {
      if (charge) return
      await deps.entries.create({
        ...common,
        kind: "charge",
        amount: -(booking.price_paise! / 100),
        source_ref: chargeRef(booking.id),
        reason: `India Post parcel ${booking.article_number}`,
      })
      return
    }
    if (!charge) return
    const [reversed] = await deps.entries.list({ partner_id: partnerId, source_ref: reversalRef(booking.id) })
    if (reversed) return
    await deps.entries.create({
      ...common,
      kind: "refund",
      amount: -Number(charge.amount),
      source_ref: reversalRef(booking.id),
      reason: `India Post parcel ${booking.article_number} cancelled`,
    })
  })
}

/* ------------------------------------------------------------- partner */

export async function tellPartner(
  container: any,
  booking: CourierBookingRow,
  what: "confirmed" | "cancelled",
  title: string,
  description: string
) {
  if (!booking.partner_id) return
  const run = !!booking.goods_transfer_id
  await createPartnerNotification(container, {
    partner_id: booking.partner_id,
    title,
    description,
    url: run ? `/production-runs/${booking.production_run_id}` : `/inventory-orders/${booking.inventory_order_id}`,
    resource_type: run ? "production_run" : "inventory_order",
    resource_id: run ? booking.production_run_id : booking.inventory_order_id,
    trigger_type: `courier_booking.${what}`,
    idempotency_key: `courier-booking-${what}:${booking.id}`,
  })
}
