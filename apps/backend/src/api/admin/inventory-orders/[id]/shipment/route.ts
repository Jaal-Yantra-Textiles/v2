/**
 * @route POST /admin/inventory-orders/:id/shipment
 * @scope admin
 *
 * #790 slice 2 — admin mirror of the partner standalone shipment endpoint
 * (feedback_partner_api_mirrors_admin): generate a real carrier shipment
 * (forward → AWB → label) for an inventory order. No ownership guard — admin
 * sees all orders. The order must be in a shippable status.
 *
 * Body: { carrier?, pickup_stock_location_id?, weight_grams?, dimensions_cm?,
 *         preferred_courier_id?, delivered_quantities? }
 * Success: 200 -> { shipment }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";
import { createInventoryOrderShipmentWorkflow } from "../../../../../workflows/inventory_orders/create-inventory-order-shipment";
import { assertShipmentAllowed } from "../../../../../workflows/inventory_orders/lib/shipment-guard";
import { isManualBookingCarrier } from "../../../../../workflows/inventory_orders/lib/manual-carriers";
import { requestManualInventoryShipment } from "../../../../../workflows/inventory_orders/manual-inventory-shipment";

/** The logged-in admin's email, used as the Shiprocket pickup contact. */
const resolveActorEmail = async (
  req: AuthenticatedMedusaRequest
): Promise<string | undefined> => {
  try {
    const actorId = (req as any).auth_context?.actor_id;
    if (!actorId) return undefined;
    const userService: any = req.scope.resolve(Modules.USER);
    const user = await userService.retrieveUser(actorId);
    return user?.email;
  } catch {
    return undefined;
  }
};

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
});

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const id = req.params.id;

  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
  }

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "status"],
    filters: { id },
  });
  if (!data?.[0]) {
    return res.status(404).json({ message: `Inventory order ${id} not found` });
  }
  assertShipmentAllowed((data[0] as any).status);

  /**
   * India Post (manual carrier): no carrier API, so there is no provider to
   * call — the request waits as `booking_pending` for the India Post bot or the
   * team, exactly as when the partner asks for it in their app. Until this
   * branch existed an admin asking for India Post got "No shipping provider
   * registered for carrier india_post" (2026-12-05).
   */
  if (isManualBookingCarrier(parsed.data.carrier)) {
    try {
      const pending = await requestManualInventoryShipment(req.scope, {
        orderId: id,
        carrier: String(parsed.data.carrier),
        pickupStockLocationId: parsed.data.pickup_stock_location_id,
        weightGrams: parsed.data.weight_grams,
        dimensionsCm: parsed.data.dimensions_cm as any,
        pickupDate: parsed.data.pickup_date,
        actingEmail: await resolveActorEmail(req),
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
      orderId: id,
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
      // Record the acting admin's email as the Shiprocket pickup contact
      // rather than falling back to the generic account email.
      actingEmail: await resolveActorEmail(req),
      actorType: "admin",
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
