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
import { getPartnerFromAuthContext, assertPartnerOwnsInventoryOrder } from "../../../helpers";
import {
  PartnerInventoryShipmentBodySchema,
  bookInventoryOrderShipmentAsPartner,
} from "../../../../../lib/inventory-order-partner-shipment";

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const orderId = req.params.orderId;

  const parsed = PartnerInventoryShipmentBodySchema.safeParse(req.body ?? {});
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

  // The booking itself lives in src/lib: the no-sign-in order link books
  // through the same function, with the same rules.
  const answer = await bookInventoryOrderShipmentAsPartner(req.scope, {
    orderId,
    partnerId: partner.id,
    actingEmail: (partner as any)?.admins?.[0]?.email || undefined,
    body: parsed.data,
  });
  return res.status(answer.status).json(answer.body);
}
