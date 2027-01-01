/**
 * A partner books a courier for an inventory order: the portal's Ship.
 *
 * One door, two ways in: the signed-in route
 * (POST /partners/inventory-orders/:orderId/shipment) and the no-sign-in order
 * link (POST /partners/order-links/:token/ship). Both run THIS code, so the
 * order status guard, the one-open-booking rule, every carrier's own limits
 * and what the booking is charged are the same whichever way the partner came.
 *
 * The caller has already proved the order is this partner's.
 */
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { createInventoryOrderShipmentWorkflow } from "../workflows/inventory_orders/create-inventory-order-shipment"
import {
  PARTNER_SHIPMENT_CARRIERS,
  findOpenBooking,
  isManualBookingCarrier,
  openBookingMessage,
} from "../workflows/inventory_orders/lib/manual-carriers"
import { assertShipmentAllowed } from "../workflows/inventory_orders/lib/shipment-guard"
import { requestManualInventoryShipment } from "../workflows/inventory_orders/manual-inventory-shipment"
import { indiaPostBooker } from "./courier-booking/booker"
import { pickupOffer } from "./courier-booking/rules"

export const PartnerInventoryShipmentBodySchema = z.object({
  carrier: z.string().optional(),
  pickup_stock_location_id: z.string().optional(),
  weight_grams: z.number().positive().optional(),
  dimensions_cm: z.object({
    length: z.number().positive(),
    breadth: z.number().positive(),
    height: z.number().positive(),
  }).partial().optional(),
  preferred_courier_id: z.union([z.string(), z.number()]).optional(),
  delivered_quantities: z.record(z.string(), z.number()).optional(),
  // Requested carrier pickup date ("YYYY-MM-DD"). Optional — omit to let
  // Shiprocket pick the earliest slot.
  pickup_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  // "HH:mm". Delhivery will not book a pickup without one (default 14:00).
  pickup_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/).optional(),
  // Declared value for this parcel (₹). Replaces the order total; at or under
  // ₹50,000 no e-way bill is needed.
  declared_value: z.number().positive().optional(),
  // GST e-way bill number (12 digits); required above ₹50,000 declared.
  eway_bill: z.string().trim().max(20).optional(),
  // #2949, Delhivery B2B only; all optional. Left out: prepaid, freight on our
  // account, no insurance. Refused (not ignored) on any other carrier/account.
  // Collect this amount (₹) from the consignee on delivery.
  cod_amount: z.number().positive().optional(),
  // "fod": the consignee pays the freight on delivery. "fop": paid at pickup.
  freight_mode: z.enum(["fod", "fop"]).optional(),
  // Who the freight is billed to. Needed, complete, with freight_mode.
  billing_address: z.object({
    name: z.string().trim(),
    company: z.string().trim(),
    consignor: z.string().trim(),
    address: z.string().trim(),
    city: z.string().trim(),
    state: z.string().trim(),
    pincode: z.string().trim(),
    phone: z.string().trim(),
    // #3027: the payer's GST number, or their PAN. One of them is required
    // when the consignee pays the freight ("fod").
    gst_number: z.string().trim().max(20),
    pan: z.string().trim().max(15),
  }).partial().optional(),
  // Insure the parcel in transit on its declared value.
  insurance: z.boolean().optional(),
  // Manual carriers only: anything the team should know when booking.
  notes: z.string().trim().max(500).optional(),
});

export type PartnerInventoryShipmentBody = z.infer<typeof PartnerInventoryShipmentBodySchema>

const SHIPMENT_FIELDS = [
  "id",
  "status",
  "inventory_shipments.id",
  "inventory_shipments.carrier",
  "inventory_shipments.awb",
  "inventory_shipments.status",
  "inventory_shipments.created_at",
]

async function orderWithShipments(container: any, orderId: string): Promise<{ status?: string; shipments: any[] }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "inventory_orders", fields: SHIPMENT_FIELDS, filters: { id: orderId } })
  const raw = (data?.[0] as any)?.inventory_shipments
  return { status: (data?.[0] as any)?.status, shipments: !raw ? [] : Array.isArray(raw) ? raw : [raw] }
}

/** The carriers a partner may book, and the booking that is still open (if any). Reads only. */
export async function partnerShipmentCarriers(container: any, orderId: string) {
  const { shipments } = await orderWithShipments(container, orderId)
  const booker = indiaPostBooker()
  const pickup_offer = booker ? pickupOffer(booker.pickup, new Date()) : null
  const openBooking = findOpenBooking(shipments)
  return {
    // India Post through JYT's account: how the parcel can be handed over, and
    // that its weight and box size are needed. Absent when the team books by hand.
    carriers: PARTNER_SHIPMENT_CARRIERS.map((c) => (c.id === "india_post" && pickup_offer ? { ...c, pickup_offer } : c)),
    open_booking: openBooking,
    open_booking_message: openBooking ? openBookingMessage(openBooking) : null,
  }
}

export type PartnerShipmentAnswer = { status: number; body: Record<string, any> }

/**
 * Book it. Answers with the HTTP status and body the portal route sends, so
 * both doors say the same thing. Throws only what the status guard throws
 * (NOT_ALLOWED: the order is not at a stage where goods can move).
 */
export async function bookInventoryOrderShipmentAsPartner(
  container: any,
  input: { orderId: string; partnerId: string; actingEmail?: string; body: PartnerInventoryShipmentBody }
): Promise<PartnerShipmentAnswer> {
  const { orderId, body } = input

  // #790 — only ship orders whose goods exist / are ready to move.
  const { status, shipments } = await orderWithShipments(container, orderId)
  assertShipmentAllowed(status)

  // One open booking at a time: a booking that is not cancelled and not yet
  // picked up blocks a second one (any carrier).
  const openBooking = findOpenBooking(shipments)
  if (openBooking) {
    return { status: 409, body: { message: openBookingMessage(openBooking), open_booking: openBooking } }
  }

  // India Post (manual): no carrier API. The request waits as
  // `booking_pending` until the team books it and fills in the AWB + label.
  if (isManualBookingCarrier(body.carrier)) {
    try {
      const pending = await requestManualInventoryShipment(container, {
        orderId,
        carrier: String(body.carrier),
        pickupStockLocationId: body.pickup_stock_location_id,
        weightGrams: body.weight_grams,
        dimensionsCm: body.dimensions_cm as any,
        pickupDate: body.pickup_date,
        notes: body.notes,
        actingEmail: input.actingEmail,
        partnerId: input.partnerId,
      })
      return { status: 200, body: { shipment: pending } }
    } catch (err: any) {
      const type = err?.type
      if (type === MedusaError.Types.NOT_FOUND) return { status: 404, body: { message: err.message } }
      if (type === MedusaError.Types.NOT_ALLOWED) return { status: 409, body: { message: err.message } }
      return { status: 400, body: { message: err?.message || "Booking request failed" } }
    }
  }

  const { result, errors } = await createInventoryOrderShipmentWorkflow(container).run({
    input: {
      orderId,
      carrier: body.carrier,
      pickupStockLocationId: body.pickup_stock_location_id,
      weightGrams: body.weight_grams,
      dimensionsCm: body.dimensions_cm as any,
      preferredCourierId: body.preferred_courier_id,
      deliveredQuantities: body.delivered_quantities,
      pickupDate: body.pickup_date,
      pickupTime: body.pickup_time,
      declaredValue: body.declared_value,
      ewayBill: body.eway_bill,
      codAmount: body.cod_amount,
      freightMode: body.freight_mode,
      billingAddress: body.billing_address as any,
      insurance: body.insurance,
      // The email lives on the partner's admin(s), not the partner org row —
      // else the Shiprocket pickup registers under the generic account email
      // instead of the partner's contact.
      actingEmail: input.actingEmail,
      actorType: "partner",
      partnerId: input.partnerId,
    },
    throwOnError: false,
  })

  if (errors && errors.length > 0) {
    const err = errors[0]?.error as any
    const type = err?.type || err?.constructor?.name
    if (type === MedusaError.Types.NOT_FOUND) return { status: 404, body: { message: err.message } }
    if (type === MedusaError.Types.NOT_ALLOWED) return { status: 403, body: { message: err.message } }
    if (type === MedusaError.Types.INVALID_DATA) return { status: 400, body: { message: err.message } }
    // Message only — the raw workflow error array carries stack traces
    // (server paths, node_modules frames) that must not reach clients.
    return { status: 400, body: { message: err?.message || "Shipment creation failed" } }
  }

  return { status: 200, body: { shipment: result } }
}
