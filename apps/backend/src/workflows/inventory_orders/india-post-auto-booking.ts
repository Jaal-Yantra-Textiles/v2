import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import InventoryOrdersStockLocationsLink from "../../links/inventory-orders-stock-locations"
import {
  originAddressFromLocation,
  resolveOriginAddress,
} from "../../modules/shipping-providers/origin-address"
import type { ShipmentAddress } from "../../modules/shipping-providers/provider-interface"
import { resolveInventoryDestinationAddress } from "./lib/inventory-order-shipment"
import {
  bookViaIndiaPostProxy,
  buildIndiaPostBookingRequest,
  indiaPostAddressProblem,
  IndiaPostProxyError,
  readIndiaPostProxyConfig,
  type IndiaPostProxyConfig,
} from "./lib/india-post-proxy"
import { recordInventoryOrderActivity } from "./lib/record-inventory-order-activity"
import { sendManualBookingAlert } from "./lib/manual-booking-alert"

export { INDIA_POST_AUTO_BOOK_EVENT } from "./lib/india-post-proxy"

export const INDIA_POST_BOT_ACTOR = "india-post-bot"

export type IndiaPostAutoBookInput = {
  orderId: string
  shipmentId: string
  /**
   * An admin pressed "Book with the bot" again after a failed or unknown
   * attempt. Without it, a shipment the bot already tried is left alone: a
   * second run makes a second real booking.
   */
  retry?: boolean
  actingEmail?: string
}

export type IndiaPostAutoBookOutcome =
  | { status: "booked"; awb: string; bookingRef: string | null }
  | { status: "failed" | "unknown"; error: string }
  | { status: "skipped"; reason: string }

/** What the team must still do after the bot has booked. */
export function indiaPostNextSteps(awb: string, bookingRef: string | null): string {
  const where = bookingRef
    ? `booking reference ${bookingRef} (Domestic booking → hourglass "Pending booking references" → ${bookingRef} → Select booking → Pay Now)`
    : `it under "Pending booking references"`
  return (
    `India Post bot booked AWB ${awb}. Still to do: pay ${where} in the India Post portal, ` +
    `download the label, then upload it on the order with "Complete booking" (AWB ${awb}).`
  )
}

/**
 * Book a `booking_pending` India Post shipment through the bot.
 *
 * Success → the shipment STAYS `booking_pending` with the article number and
 * booking reference saved. The bot does not pay and cannot fetch the label, so
 * the team pays the reference, downloads the label and finishes with "Complete
 * booking" (AWB pre-filled). Only then does the partner see the AWB and label.
 * Failure → the shipment stays `booking_pending` for staff, and the team gets the
 * "requested" email with what went wrong. Never throws for a bot failure.
 */
export async function autoBookIndiaPostShipment(
  container: MedusaContainer,
  input: IndiaPostAutoBookInput,
  deps: { config?: IndiaPostProxyConfig | null; book?: typeof bookViaIndiaPostProxy } = {}
): Promise<IndiaPostAutoBookOutcome> {
  const config = deps.config !== undefined ? deps.config : readIndiaPostProxyConfig()
  if (!config) return { status: "skipped", reason: "India Post bot is not configured" }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "shipping_address", "inventory_shipments.*"],
    filters: { id: input.orderId },
  })
  const order = data?.[0]
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Inventory order ${input.orderId} not found`)
  }
  const shipment = ((order.inventory_shipments || []) as any[]).find((s) => s?.id === input.shipmentId)
  if (!shipment) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Shipment ${input.shipmentId} is not on inventory order ${input.orderId}`
    )
  }
  if (String(shipment.carrier) !== "india_post") {
    return { status: "skipped", reason: `carrier is ${shipment.carrier}, not India Post` }
  }
  if (shipment.status !== "booking_pending") {
    return { status: "skipped", reason: `shipment is '${shipment.status}', not waiting for a booking` }
  }
  const previous = (shipment.metadata as any)?.auto_booking
  if (previous?.status === "running") {
    return { status: "skipped", reason: "the bot is already booking this shipment" }
  }
  if (previous?.status === "booked") {
    // Never twice: that would be a second real booking.
    return { status: "skipped", reason: `the bot already booked AWB ${previous.article_number}` }
  }
  if (previous && !input.retry) {
    return { status: "skipped", reason: `the bot already tried (${previous.status}); an admin can retry` }
  }

  const fulfilledOrders: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const writeAttempt = async (auto: Record<string, unknown>) => {
    const { data: fresh } = await query.graph({
      entity: "inventory_shipment",
      fields: ["id", "metadata"],
      filters: { id: shipment.id },
    })
    const meta = (fresh?.[0]?.metadata as Record<string, unknown>) || {}
    await fulfilledOrders.updateInventoryShipments({
      id: shipment.id,
      metadata: { ...meta, auto_booking: auto },
    })
  }

  const startedAt = new Date().toISOString()
  const attempts = Number(previous?.attempts || 0) + 1
  await writeAttempt({ status: "running", started_at: startedAt, attempts })

  // Both ends, the same way the carrier shipment workflow resolves them.
  let fromLocation: any = null
  let toLocation: any = null
  try {
    const { data: links } = await query.graph({
      entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
      fields: ["to_location", "from_location", "stock_location.id", "stock_location.name", "stock_location.address.*"],
      filters: { inventory_orders_id: order.id },
    })
    toLocation = (links || []).find((l: any) => l?.to_location)?.stock_location || null
    fromLocation = (links || []).find((l: any) => l?.from_location)?.stock_location || null
  } catch {
    // the address checks below say what is missing
  }
  const from: ShipmentAddress | undefined = shipment.pickup_stock_location_id
    ? await resolveOriginAddress(container, shipment.pickup_stock_location_id)
    : originAddressFromLocation(fromLocation)
  const dest = resolveInventoryDestinationAddress(order.shipping_address, toLocation?.address, toLocation?.name)
  const to: ShipmentAddress = {
    name: [dest.first_name, dest.last_name].filter(Boolean).join(" ") || dest.company || toLocation?.name || "",
    phone: dest.phone || "",
    address_1: dest.address_1 || "",
    address_2: dest.address_2 || undefined,
    city: dest.city || "",
    state: dest.province || "",
    pincode: String(dest.postal_code || ""),
    country: String(dest.country_code || "IN").toUpperCase(),
  }

  const mb = (shipment.metadata as any)?.manual_booking || {}
  const alertBase = {
    orderId: order.id,
    shipmentId: shipment.id,
    carrier: "india_post",
    partnerId: mb.requested_by_partner_id ?? null,
    weightGrams: shipment.weight_grams ?? null,
    dimensionsCm: shipment.dimensions_cm ?? null,
    pickupDate: mb.pickup_date ?? null,
    requestedAt: mb.requested_at ?? null,
    requestedBy: mb.requested_by ?? null,
  }

  const fail = async (outcome: "failed" | "unknown", error: string, jobId: string | null = null) => {
    await writeAttempt({
      status: outcome,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      attempts,
      error,
      ...(jobId ? { job_id: jobId } : {}),
    })
    const action =
      outcome === "unknown"
        ? "A booking MAY have been made: check Pending booking references in the India Post portal before booking by hand."
        : "Nothing was booked: book it by hand."
    await recordInventoryOrderActivity(container, {
      inventory_order_id: order.id,
      activity_type: "lifecycle_event",
      kind: "shipment_auto_booking_failed",
      actor_type: "system",
      actor_id: INDIA_POST_BOT_ACTOR,
      summary: `India Post bot could not book the parcel: ${error}. ${action}`,
      payload: { shipment_id: shipment.id, outcome, error, job_id: jobId },
    })
    // The team only hears about a request when they have to act on it.
    await sendManualBookingAlert(container, "requested", {
      ...alertBase,
      notes: [mb.notes, `India Post bot failed: ${error}. ${action}`].filter(Boolean).join(" | "),
    })
    return { status: outcome, error } as const
  }

  const fromProblem = indiaPostAddressProblem(from, "Ship-from")
  const toProblem = indiaPostAddressProblem(to, "Destination")
  if (fromProblem || toProblem) {
    return fail("failed", [fromProblem, toProblem].filter(Boolean).join("; "))
  }

  const body = buildIndiaPostBookingRequest({
    from: from!,
    to,
    weightGrams: shipment.weight_grams,
    dimensionsCm: shipment.dimensions_cm,
  })

  let booking
  try {
    booking = await (deps.book ?? bookViaIndiaPostProxy)(config, body)
  } catch (e: any) {
    if (e instanceof IndiaPostProxyError) return fail(e.outcome, e.message, e.jobId)
    return fail("unknown", String(e?.message || e))
  }

  // The parcel IS booked now. Record that first, so a failure below can never
  // make it look unbooked (and invite a second, real booking).
  const nextSteps = indiaPostNextSteps(booking.articleNumber, booking.bookingRef)
  await writeAttempt({
    status: "booked",
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    attempts,
    article_number: booking.articleNumber,
    booking_ref: booking.bookingRef,
    service: booking.service,
    charged_weight_grams: booking.chargedWeight,
    job_id: booking.jobId,
    run_id: booking.runId,
  })
  await recordInventoryOrderActivity(container, {
    inventory_order_id: order.id,
    activity_type: "lifecycle_event",
    kind: "shipment_auto_booked",
    actor_type: "system",
    actor_id: input.actingEmail || INDIA_POST_BOT_ACTOR,
    summary: nextSteps,
    payload: {
      shipment_id: shipment.id,
      awb: booking.articleNumber,
      booking_ref: booking.bookingRef,
      job_id: booking.jobId,
    },
  })
  // Same "someone must act" email as a hand-booked request, with the steps.
  await sendManualBookingAlert(container, "requested", {
    ...alertBase,
    notes: [mb.notes, nextSteps].filter(Boolean).join(" | "),
  })
  return { status: "booked", awb: booking.articleNumber, bookingRef: booking.bookingRef }
}
