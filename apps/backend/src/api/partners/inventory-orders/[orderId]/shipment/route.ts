/**
 * @route POST /partners/inventory-orders/:orderId/shipment
 * @scope partner
 *
 * #790 slice 2 — standalone carrier-shipment creation for an inventory order
 * (forward → AWB → label), decoupled from the partner /complete path. The
 * acting partner must own the order (IDOR guard, #778 C1) and the order must be
 * in a shippable status (Ready for Delivery / Processing / Partial / Shipped).
 *
 * Body: { carrier?, pickup_stock_location_id?, weight_grams?, dimensions_cm?,
 *         preferred_courier_id?, delivered_quantities? }
 * Success: 200 -> { shipment }
 * 409:     the order already has an open booking (not cancelled, not yet
 *          picked up) -> { message, open_booking }
 * Errors:  surfaced from the workflow's clean MedusaError (no pickup configured,
 *          provider missing, …) as a proper 4xx with the actionable message.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";
import { getPartnerFromAuthContext, assertPartnerOwnsInventoryOrder } from "../../../helpers";
import { createInventoryOrderShipmentWorkflow } from "../../../../../workflows/inventory_orders/create-inventory-order-shipment";
import { assertShipmentAllowed } from "../../../../../workflows/inventory_orders/lib/shipment-guard";
import { findOpenBooking, isManualBookingCarrier, openBookingMessage } from "../../../../../workflows/inventory_orders/lib/manual-carriers";
import { requestManualInventoryShipment } from "../../../../../workflows/inventory_orders/manual-inventory-shipment";

const bodySchema = z.object({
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

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const orderId = req.params.orderId;

  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
  }

  if (!req.auth_context?.actor_id) {
    return res.status(401).json({ error: "Partner authentication required" });
  }
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope);
  if (!partner) {
    return res.status(401).json({ error: "Partner authentication required" });
  }
  // #778 C1 — ownership guard (throws NOT_FOUND → 404; closes the IDOR).
  await assertPartnerOwnsInventoryOrder(req.scope, orderId, partner.id);

  // #790 — only ship orders whose goods exist / are ready to move.
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "inventory_shipments.id",
      "inventory_shipments.carrier",
      "inventory_shipments.awb",
      "inventory_shipments.status",
      "inventory_shipments.created_at",
    ],
    filters: { id: orderId },
  });
  assertShipmentAllowed((data?.[0] as any)?.status);

  // One open booking at a time: a booking that is not cancelled and not yet
  // picked up blocks a second one (any carrier).
  const rawShipments = (data?.[0] as any)?.inventory_shipments;
  const openBooking = findOpenBooking(
    !rawShipments ? [] : Array.isArray(rawShipments) ? rawShipments : [rawShipments]
  );
  if (openBooking) {
    return res.status(409).json({ message: openBookingMessage(openBooking), open_booking: openBooking });
  }

  // India Post (manual): no carrier API. The request waits as
  // `booking_pending` until the team books it and fills in the AWB + label.
  if (isManualBookingCarrier(parsed.data.carrier)) {
    try {
      const pending = await requestManualInventoryShipment(req.scope, {
        orderId,
        carrier: String(parsed.data.carrier),
        pickupStockLocationId: parsed.data.pickup_stock_location_id,
        weightGrams: parsed.data.weight_grams,
        dimensionsCm: parsed.data.dimensions_cm as any,
        pickupDate: parsed.data.pickup_date,
        notes: parsed.data.notes,
        actingEmail: (partner as any)?.admins?.[0]?.email || undefined,
        partnerId: partner.id,
      });
      return res.status(200).json({ shipment: pending });
    } catch (err: any) {
      const type = err?.type;
      if (type === MedusaError.Types.NOT_FOUND) return res.status(404).json({ message: err.message });
      if (type === MedusaError.Types.NOT_ALLOWED) return res.status(409).json({ message: err.message });
      return res.status(400).json({ message: err?.message || "Booking request failed" });
    }
  }

  const { result, errors } = await createInventoryOrderShipmentWorkflow(req.scope).run({
    input: {
      orderId,
      carrier: parsed.data.carrier,
      pickupStockLocationId: parsed.data.pickup_stock_location_id,
      weightGrams: parsed.data.weight_grams,
      dimensionsCm: parsed.data.dimensions_cm as any,
      preferredCourierId: parsed.data.preferred_courier_id,
      deliveredQuantities: parsed.data.delivered_quantities,
      pickupDate: parsed.data.pickup_date,
      pickupTime: parsed.data.pickup_time,
      declaredValue: parsed.data.declared_value,
      ewayBill: parsed.data.eway_bill,
      codAmount: parsed.data.cod_amount,
      freightMode: parsed.data.freight_mode,
      billingAddress: parsed.data.billing_address as any,
      insurance: parsed.data.insurance,
      // The email lives on the partner's admin(s), not the partner org row, so
      // pull the first admin's email — else the Shiprocket pickup registers
      // under the generic account email instead of the partner's contact.
      actingEmail: (partner as any)?.admins?.[0]?.email || undefined,
      actorType: "partner",
      partnerId: partner.id,
    },
    throwOnError: false,
  });

  if (errors && errors.length > 0) {
    const err = errors[0]?.error as any;
    const type = err?.type || err?.constructor?.name;
    if (type === MedusaError.Types.NOT_FOUND) return res.status(404).json({ message: err.message });
    if (type === MedusaError.Types.NOT_ALLOWED) return res.status(403).json({ message: err.message });
    if (type === MedusaError.Types.INVALID_DATA) return res.status(400).json({ message: err.message });
    // Message only — the raw workflow error array carries stack traces
    // (server paths, node_modules frames) that must not reach clients.
    return res.status(400).json({ message: err?.message || "Shipment creation failed" });
  }

  return res.status(200).json({ shipment: result });
}
