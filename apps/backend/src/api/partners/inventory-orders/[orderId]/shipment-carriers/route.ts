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
import { partnerShipmentCarriers } from "../../../../../lib/inventory-order-partner-shipment";

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  if (!req.auth_context?.actor_id) {
    return res.status(401).json({ error: "Partner authentication required" });
  }
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope);
  if (!partner) {
    return res.status(401).json({ error: "Partner authentication required" });
  }
  await assertPartnerOwnsInventoryOrder(req.scope, req.params.orderId, partner.id);
  return res.status(200).json(await partnerShipmentCarriers(req.scope, req.params.orderId));
}
