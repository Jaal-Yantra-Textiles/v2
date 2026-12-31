import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { PARTNER_MODULE } from "../../modules/partner"
import { PRODUCTION_RUNS_MODULE } from "../../modules/production_runs"
import {
  adminMaterialsUrl,
  adminProductionRunUrl,
  sendManualBookingAlert,
} from "../../workflows/inventory_orders/lib/manual-booking-alert"
import { recordInventoryOrderActivity } from "../../workflows/inventory_orders/lib/record-inventory-order-activity"
import { containerMakerOrderDeps, lockKey } from "../jyt-link-maker-orders"
import { createPartnerNotification } from "../notifications/create-partner-notification"
import { staffCourierBooking, type CourierBookingRow } from "./rules"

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

/* --------------------------------------------------------------- staff */

/** Timeline and email. Best effort: the booking row is the record. */
export async function tellStaff(container: any, booking: CourierBookingRow, more?: string) {
  const view = staffCourierBooking(booking)!
  const text = [`India Post: ${view.label.toLowerCase()}.`, view.line, booking.error, more].filter(Boolean).join(" ")
  const payload = {
    courier_booking_id: booking.id,
    shipment_id: booking.inventory_shipment_id,
    status: booking.status,
    booking_ref: booking.booking_ref,
  }
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const shipment = await container
      .resolve(FULLFILLED_ORDERS_MODULE)
      .retrieveInventoryShipment(booking.inventory_shipment_id)
    if (booking.inventory_order_id) {
      await recordInventoryOrderActivity(container, {
        inventory_order_id: booking.inventory_order_id,
        activity_type: "lifecycle_event",
        kind: "shipment_waiting_for_jyt",
        actor_type: "system",
        actor_id: null,
        summary: text,
        payload,
      })
    } else {
      await recordRunLine(container, booking, "goods_transfer_waiting_for_jyt", text, payload)
    }
    const partner = booking.partner_id
      ? await container
          .resolve(PARTNER_MODULE)
          .retrievePartner(booking.partner_id, { select: ["id", "name"] })
          .catch(() => null)
      : null
    await sendManualBookingAlert(container, "requested", {
      orderId: booking.inventory_order_id ?? booking.production_run_id ?? booking.id,
      ...(booking.inventory_order_id ? {} : { adminUrl: booking.production_run_id ? adminProductionRunUrl(booking.production_run_id) : adminMaterialsUrl() }),
      shipmentId: booking.inventory_shipment_id,
      carrier: booking.carrier,
      partnerId: booking.partner_id,
      partnerName: partner?.name ?? (booking.inventory_order_id ? null : "JYT"),
      weightGrams: shipment.weight_grams,
      dimensionsCm: shipment.dimensions_cm,
      pickupDate: booking.pickup_date,
      requestedAt: new Date(booking.created_at).toISOString(),
      requestedBy: booking.requested_by,
      notes: [shipment.metadata?.manual_booking?.notes, text].filter(Boolean).join(" | "),
    })
  } catch (e: any) {
    logger.error(`[india-post] ${booking.id} is '${booking.status}' but staff could not be told: ${e?.message}`)
  }
}

/** A line on the production run's timeline. Best effort. */
export async function recordRunLine(
  container: any,
  booking: CourierBookingRow,
  kind: string,
  summary: string,
  payload: Record<string, unknown>,
  actorId: string | null = null
) {
  await container
    .resolve(PRODUCTION_RUNS_MODULE)
    .createProductionRunActivities({
      production_run_id: booking.production_run_id,
      activity_type: "lifecycle_event",
      kind,
      actor_type: actorId ? "admin" : "system",
      actor_id: actorId,
      partner_id: booking.partner_id,
      channel: null,
      message_id: null,
      template_name: null,
      recipient: null,
      summary,
      payload: { goods_transfer_id: booking.goods_transfer_id, ...payload },
      occurred_at: new Date(),
    })
    .catch(() => undefined)
}
