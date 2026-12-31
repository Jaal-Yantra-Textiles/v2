import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { chargeBookedCourier, dropCourierCharge } from "../courier-charge"
import { tellParcelMoved } from "../parcel-bells"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import {
  assertInventoryShipmentCancellable,
  cancelInventoryOrderShipment,
} from "../../workflows/inventory_orders/cancel-inventory-order-shipment"
import { completeManualInventoryShipment } from "../../workflows/inventory_orders/manual-inventory-shipment"
import { resolveExternalTrackingUrl } from "../../workflows/orders/external-awb"
import { cancelCourierBooking } from "./cancel"
import { moveBalance, recordRunLine, tellPartner } from "./effects"
import { confirmedMessage, decidedBearer, type CostBearer, type CourierBookingRow } from "./rules"
import { courierBookingById, moveCourierBooking, withCourierBookingLock } from "./store"

/**
 * A person at JYT finished the booking on India Post's site (or it will not
 * happen). Only this makes a parcel real for the partner, and only this moves
 * money.
 */

const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)
const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

export type ConfirmInput = {
  bookingId: string
  /** Left out: the number the booker returned. */
  awb?: string
  trackingUrl?: string
  labelUrl?: string
  notes?: string
  /** Rupees. Left out: the price the booker returned. */
  price?: number
  /** Needed only when the records do not say who pays. */
  costBearer?: CostBearer
  actingEmail?: string
}

/**
 * Confirm, once. A repeat finishes whatever the first one did not, charges
 * nothing again, and keeps the first answer to every question.
 */
export const confirmCourierBooking = (container: any, input: ConfirmInput) =>
  withCourierBookingLock(container, input.bookingId, async () => {
    let booking = await courierBookingById(container, input.bookingId)
    const already = booking.status === "confirmed"
    if (!already) {
      if (booking.status === "cancelled") throw refuse("This booking was cancelled.")
      if (booking.status === "needs_approval") throw refuse("Approve this parcel first. It is not booked yet.")
      if (booking.status === "queued" || booking.status === "booking") {
        throw refuse("This parcel is still being booked. Wait until it has finished.")
      }
      const awb = String(input.awb || booking.article_number || "").trim()
      if (!awb) throw invalid("Enter the India Post article number.")
      const bearer = decidedBearer(booking, input.costBearer)
      const price = input.price === undefined ? booking.price_paise : Math.round(input.price * 100)
      if (bearer === "partner" && !(Number(price) > 0)) throw invalid("Enter what India Post charged for this parcel.")
      await assertAwbUnused(container, booking, awb)
      const confirmed = await moveCourierBooking(
        container,
        booking.id,
        ["awaiting_confirmation", "unclear", "not_booked"],
        {
          status: "confirmed",
          article_number: awb,
          price_paise: price,
          cost_bearer: bearer,
          confirmed_at: new Date(),
          confirmed_by: input.actingEmail ?? null,
        }
      )
      if (!confirmed) throw refuse("This booking changed while you were confirming it. Look again.")
      booking = confirmed
    }
    if (booking.cost_bearer === "partner") await moveBalance(container, booking, "charge")
    const shipment = booking.goods_transfer_id
      ? await shipTransfer(container, booking, input)
      : await shipOrder(container, booking, input)
    if (booking.goods_transfer_id && booking.cost_bearer === "jyt") {
      await chargeBookedCourier(container, booking.goods_transfer_id, booking.price_paise, input.actingEmail ?? null)
    }
    await tellPartner(container, booking, "confirmed", "India Post parcel confirmed", confirmedMessage(booking))
    return { booking, shipment, already }
  })

async function assertAwbUnused(container: any, booking: CourierBookingRow, awb: string) {
  const same = await container
    .resolve(FULLFILLED_ORDERS_MODULE)
    .listInventoryShipments({ awb, carrier: booking.carrier }, { take: 10 })
  if (same.some((s: any) => s.id !== booking.inventory_shipment_id && s.status !== "cancelled")) {
    throw refuse(`${awb} is already used by another parcel.`)
  }
}

async function shipOrder(container: any, booking: CourierBookingRow, input: ConfirmInput) {
  const shipment = await container
    .resolve(FULLFILLED_ORDERS_MODULE)
    .retrieveInventoryShipment(booking.inventory_shipment_id)
  if (shipment.status !== "booking_pending") return shipment
  return completeManualInventoryShipment(container, {
    orderId: booking.inventory_order_id!,
    shipmentId: shipment.id,
    awb: booking.article_number!,
    trackingUrl: input.trackingUrl,
    labelUrl: input.labelUrl,
    notes: input.notes,
    actingEmail: input.actingEmail,
    confirmedBookingId: booking.id,
  })
}

async function shipTransfer(container: any, booking: CourierBookingRow, input: ConfirmInput) {
  const goods = container.resolve(FULLFILLED_ORDERS_MODULE)
  const awb = booking.article_number!
  let shipment = await goods.retrieveInventoryShipment(booking.inventory_shipment_id)
  if (shipment.status === "booking_pending") {
    shipment = await goods.updateInventoryShipments({
      id: shipment.id,
      awb,
      tracking_number: awb,
      tracking_url: resolveExternalTrackingUrl(booking.carrier, awb, input.trackingUrl) || null,
      label_url: input.labelUrl ?? null,
      status: "created",
    })
    // JYT's material is recorded as moving from the start, so the hop itself has nowhere to go on to.
    if (!booking.production_run_id) await tellParcelMoved(container, booking.goods_transfer_id!, "sent")
  }
  // Only a hop still waiting: one already received or cancelled stays as it is.
  const moved = await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `update goods_transfer set status = 'in_transit', shipped_at = now(), updated_at = now()
        where id = ? and status = 'draft' returning id`,
    [booking.goods_transfer_id]
  )
  if (moved.rows.length) {
    await recordRunLine(
      container,
      booking,
      "goods_transfer_shipped",
      `India Post parcel confirmed by JYT (AWB ${awb})`,
      { awb, carrier: booking.carrier },
      input.actingEmail ?? null
    )
    await tellParcelMoved(container, booking.goods_transfer_id!, "sent")
  }
  return shipment
}

/* -------------------------------------------------------------- cancel */

/** Staff cancel from the booking itself; the parcel and its hop go with it. */
export async function cancelByStaff(
  container: any,
  input: { bookingId: string; reason?: string; actingEmail?: string }
) {
  const booking = await courierBookingById(container, input.bookingId)
  if (booking.goods_transfer_id) return cancelTransferBooking(container, booking, input)
  await cancelInventoryOrderShipment(container, {
    orderId: booking.inventory_order_id!,
    shipmentId: booking.inventory_shipment_id,
    reason: input.reason,
    actingEmail: input.actingEmail,
  })
  return courierBookingById(container, booking.id)
}

/** The same for a hop of a production run. */
export async function cancelTransferBooking(
  container: any,
  booking: CourierBookingRow,
  input: { reason?: string; actingEmail?: string }
) {
  const goods = container.resolve(FULLFILLED_ORDERS_MODULE)
  const [transfer, shipment] = await Promise.all([
    goods.retrieveGoodsTransfer(booking.goods_transfer_id),
    goods.retrieveInventoryShipment(booking.inventory_shipment_id),
  ])
  if (transfer.status === "delivered") throw refuse("The pieces have arrived, so this parcel cannot be cancelled.")
  if (shipment.status !== "cancelled") assertInventoryShipmentCancellable(shipment.status)
  const cancelled = await cancelCourierBooking(container, booking.id, input.actingEmail)
  await goods.updateInventoryShipments({ id: shipment.id, status: "cancelled" })
  // A second cancel must not touch the cost of the booking that came after this one.
  if (transfer.shipment_id === shipment.id) await dropCourierCharge(container, transfer.id, input.actingEmail ?? null)
  // JYT's material still has to reach the maker: only its courier is gone, so another can be booked.
  await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    booking.production_run_id
      ? `update goods_transfer set status = 'cancelled', updated_at = now()
          where id = ? and shipment_id = ? and status in ('draft', 'in_transit')`
      : `update goods_transfer set shipment_id = null, updated_at = now()
          where id = ? and shipment_id = ? and status in ('draft', 'in_transit')`,
    [transfer.id, shipment.id]
  )
  await recordRunLine(
    container,
    booking,
    "goods_transfer_cancelled",
    `India Post parcel cancelled${input.reason ? `: ${input.reason}` : ""}`,
    { reason: input.reason ?? null },
    input.actingEmail ?? null
  )
  return cancelled
}
