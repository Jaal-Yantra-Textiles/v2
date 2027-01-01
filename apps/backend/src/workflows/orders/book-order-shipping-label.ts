import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"

import { ensureOrderFulfillment } from "./fulfillment-context"
import { createShiprocketShipmentForFulfillment } from "./shiprocket-shipment"

/**
 * Workflow: book-order-shipping-label (#2900)
 *
 * Books the carrier shipment + label for a whole order, the same way
 * `POST /admin/orders/:id/fulfillment-label` does (ensureOrderFulfillment →
 * createShiprocketShipmentForFulfillment). It exists so a VISUAL FLOW can book
 * a courier: flows only reach code through a registered workflow
 * (`trigger_workflow`). The "book courier on a date/time" flow that
 * `POST /admin/orders/:id/scheduled-label-bookings` creates calls this.
 *
 * Why later and not now: booking a label (DTDC especially) also files the
 * pickup. When the maker isn't packed, the carrier attempts it and logs "Not
 * Picked" — order #5024's DTDC AWB failed pickup three times and was voided.
 *
 * 🔴 IDEMPOTENT ON PURPOSE. A booking costs wallet money and cancelling the
 * fulfillment does NOT void the waybill. So if the order already has a LIVE
 * waybill (a non-cancelled fulfillment whose `data.waybill` is set) this books
 * nothing and returns `skipped`. A voided waybill reads as gone: cancel-shipment
 * NULLS `data.waybill` (see planCancelledFulfillmentData), so an order whose
 * last AWB was voided books afresh. A cancelled ORDER is never booked.
 *
 * No compensation: a waybill the carrier accepted cannot be rolled back here
 * (that is `cancel_order_shipment`, admin-only, and costs money).
 */

export type BookOrderShippingLabelInput = {
  order_id: string
  carrier: string
  weight_grams?: number | string | null
  dimensions_cm?: {
    length?: number | string
    width?: number | string
    height?: number | string
  } | null
  preferred_courier_id?: string | number | null
}

export type BookOrderShippingLabelResult =
  | {
      status: "booked"
      order_id: string
      fulfillment_id: string
      carrier: string
      awb: string | null
      label_url: string | null
      /** Our own label (courier's AWB barcode), when the courier is mapped. */
      branded_label_url: string | null
      tracking_url: string | null
    }
  | {
      status: "skipped"
      order_id: string
      reason: "live_waybill" | "order_canceled"
      awb?: string | null
      fulfillment_id?: string | null
    }

/** A positive finite number, or undefined (never 0 / NaN). Flow inputs arrive as strings. */
export const positiveNumber = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** All three sides or nothing: a partial box can't be turned into a volume. */
export function normalizeDimensions(
  dims: BookOrderShippingLabelInput["dimensions_cm"]
): { length: number; width: number; height: number } | undefined {
  if (!dims) return undefined
  const length = positiveNumber(dims.length)
  const width = positiveNumber(dims.width)
  const height = positiveNumber(dims.height)
  return length && width && height ? { length, width, height } : undefined
}

/**
 * The order's live waybill, if any: a non-cancelled fulfillment whose
 * `data.waybill` is truthy. A voided waybill is nulled by cancel-shipment, so it
 * does not count.
 */
export function findLiveWaybill(
  fulfillments: Array<{ id: string; canceled_at?: any; data?: Record<string, any> | null }> | null | undefined
): { fulfillment_id: string; awb: string; carrier: string | null } | null {
  for (const f of fulfillments || []) {
    if (f?.canceled_at) continue
    const awb = f?.data?.waybill
    if (awb) {
      return {
        fulfillment_id: f.id,
        awb: String(awb),
        carrier: f.data?.carrier ? String(f.data.carrier) : null,
      }
    }
  }
  return null
}

export async function readOrderBookingState(container: MedusaContainer, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "status",
      "fulfillments.id",
      "fulfillments.canceled_at",
      "fulfillments.data",
    ],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} not found`)
  }
  return {
    order,
    liveWaybill: findLiveWaybill(order.fulfillments),
  }
}

export async function bookOrderShippingLabel(
  container: MedusaContainer,
  input: BookOrderShippingLabelInput
): Promise<BookOrderShippingLabelResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const orderId = String(input?.order_id || "").trim()
  const carrier = String(input?.carrier || "").trim().toLowerCase()
  if (!orderId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "order_id is required")
  }
  if (!carrier) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "carrier is required")
  }

  const { order, liveWaybill } = await readOrderBookingState(container, orderId)
  if (order.status === "canceled") {
    logger.info(`[book-order-shipping-label] order ${orderId} is canceled — not booking`)
    return { status: "skipped", order_id: orderId, reason: "order_canceled" }
  }
  if (liveWaybill) {
    logger.info(
      `[book-order-shipping-label] order ${orderId} already has live ${liveWaybill.carrier || ""} AWB ${liveWaybill.awb} — not booking again`
    )
    return {
      status: "skipped",
      order_id: orderId,
      reason: "live_waybill",
      awb: liveWaybill.awb,
      fulfillment_id: liveWaybill.fulfillment_id,
    }
  }

  const preferred = input.preferred_courier_id
  const fulfillmentId = await ensureOrderFulfillment(container, orderId)
  const shipment = await createShiprocketShipmentForFulfillment(container, {
    orderId,
    fulfillmentId,
    carrier,
    preferredCourierId: preferred !== null && preferred !== undefined && preferred !== "" ? preferred : undefined,
    weightGrams: positiveNumber(input.weight_grams),
    dimensionsCm: normalizeDimensions(input.dimensions_cm),
  })

  logger.info(
    `[book-order-shipping-label] booked ${carrier} AWB ${shipment?.awb || "(none)"} for order ${orderId}`
  )
  return {
    status: "booked",
    order_id: orderId,
    fulfillment_id: shipment.fulfillment_id,
    carrier,
    awb: shipment?.awb ? String(shipment.awb) : null,
    label_url: shipment?.label_url || null,
    branded_label_url: shipment?.branded_label_url || null,
    tracking_url: shipment?.tracking_url || null,
  }
}

/** Best-effort admin feed alert; never fails the booking. */
async function alertDesk(container: MedusaContainer, title: string, description: string, orderId: string) {
  try {
    await (container.resolve(Modules.NOTIFICATION) as any).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      data: { title, description, metadata: { kind: "scheduled_label_booking", order_id: orderId } },
    })
  } catch {
    /* best-effort */
  }
}

/**
 * The step tells the admin feed what happened, because this runs unattended
 * (a scheduled flow) and nobody is watching a toast: booked (with the AWB),
 * skipped (and why), or failed (with the carrier's message — an empty wallet
 * is the usual one). A failure is re-thrown so the flow run reads as failed.
 */
export const bookOrderShippingLabelStep = createStep(
  "book-order-shipping-label-step",
  async (input: BookOrderShippingLabelInput, { container }) => {
    const orderId = String(input?.order_id || "")
    const carrier = String(input?.carrier || "").toUpperCase()
    try {
      const result = await bookOrderShippingLabel(container, input)
      if (result.status === "booked") {
        await alertDesk(
          container,
          `Courier booked: ${carrier} for ${orderId}`,
          `AWB ${result.awb || "(none returned)"}${result.label_url ? ` · courier label ${result.label_url}` : ""}${result.branded_label_url ? ` · our label ${result.branded_label_url}` : ""}`,
          orderId
        )
      } else {
        await alertDesk(
          container,
          `Scheduled courier booking skipped for ${orderId}`,
          result.reason === "live_waybill"
            ? `The order already has a live waybill (${result.awb}). Nothing was booked.`
            : "The order is cancelled. Nothing was booked.",
          orderId
        )
      }
      return new StepResponse(result)
    } catch (e: any) {
      await alertDesk(
        container,
        `Scheduled courier booking FAILED for ${orderId}`,
        `${carrier}: ${e?.message || e}. Check the order and the carrier dashboard for a waybill before booking again.`,
        orderId
      )
      throw e
    }
  }
)

export const bookOrderShippingLabelWorkflow = createWorkflow(
  "book-order-shipping-label",
  (input: BookOrderShippingLabelInput) => {
    const result = bookOrderShippingLabelStep(input)
    return new WorkflowResponse(result)
  }
)

export default bookOrderShippingLabelWorkflow
