/**
 * @route GET /partners/inventory-orders/:orderId/shipment-carriers
 * @scope partner
 *
 * The carriers a partner may book this order's shipment with, and how each is
 * booked (`api` now, or `manual`: the team books it and the AWB appears
 * later). Replaces the lists hardcoded in the web and native apps.
 *
 * `open_booking` (with `open_booking_message`) is set while the order already
 * has a booking that is not cancelled and not yet picked up; the apps then
 * show that instead of the booking form (the POST refuses with 409 anyway).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework";
import { getPartnerFromAuthContext, assertPartnerOwnsInventoryOrder } from "../../../helpers";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { indiaPostBooker } from "../../../../../lib/courier-booking/booker";
import { pickupOffer } from "../../../../../lib/courier-booking/rules";
import { PARTNER_SHIPMENT_CARRIERS, findOpenBooking, openBookingMessage } from "../../../../../workflows/inventory_orders/lib/manual-carriers";

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!req.auth_context?.actor_id) {
    return res.status(401).json({ error: "Partner authentication required" });
  }
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope);
  if (!partner) {
    return res.status(401).json({ error: "Partner authentication required" });
  }
  await assertPartnerOwnsInventoryOrder(req.scope, req.params.orderId, partner.id);
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "inventory_shipments.id",
      "inventory_shipments.carrier",
      "inventory_shipments.awb",
      "inventory_shipments.status",
      "inventory_shipments.created_at",
    ],
    filters: { id: req.params.orderId },
  });
  const booker = indiaPostBooker();
  const pickup_offer = booker ? pickupOffer(booker.pickup, new Date()) : null;
  const raw = (data?.[0] as any)?.inventory_shipments;
  const openBooking = findOpenBooking(!raw ? [] : Array.isArray(raw) ? raw : [raw]);
  return res.status(200).json({
    // India Post through JYT's account: how the parcel can be handed over, and
    // that its weight and box size are needed. Absent when the team books by hand.
    carriers: PARTNER_SHIPMENT_CARRIERS.map((c) => (c.id === "india_post" && pickup_offer ? { ...c, pickup_offer } : c)),
    open_booking: openBooking,
    open_booking_message: openBooking ? openBookingMessage(openBooking) : null,
  });
}
