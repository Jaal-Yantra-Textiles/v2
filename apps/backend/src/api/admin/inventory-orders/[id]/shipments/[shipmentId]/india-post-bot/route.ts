/**
 * @route POST /admin/inventory-orders/:id/shipments/:shipmentId/india-post-bot
 * @scope admin
 *
 * Send a waiting India Post request to the booking bot: one it never saw, or
 * one that certainly was not booked. Answers 202 straight away; the result
 * lands on the shipment's `courier_booking`.
 *
 * An unclear result is refused: a booking may already be in the cart.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import { actorEmail } from "../../../../../../../lib/actor-email";
import { openCourierBooking, orderCost, orderParcelEnds, queueCourierBooking } from "../../../../../../../lib/courier-booking/book";
import { indiaPostBooker } from "../../../../../../../lib/courier-booking/booker";
import { offeredPricePaise, priceParcel } from "../../../../../../../lib/courier-booking/price";
import { readParcel, readPickupDate, staffCourierBooking } from "../../../../../../../lib/courier-booking/rules";
import { courierBookingsOf, requeueNotBooked } from "../../../../../../../lib/courier-booking/store";
import InventoryOrdersStockLocationsLink from "../../../../../../../links/inventory-orders-stock-locations";

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { id, shipmentId } = req.params;
  const booker = indiaPostBooker();
  if (!booker) {
    return res.status(409).json({ message: "The India Post bot is not configured on this server." });
  }
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "buyer_partner_id", "inventory_shipments.*"],
    filters: { id },
  });
  const shipment = ((data?.[0]?.inventory_shipments || []) as any[]).find((s) => s?.id === shipmentId);
  if (!shipment) {
    return res.status(404).json({ message: `Shipment ${shipmentId} is not on inventory order ${id}` });
  }
  if (shipment.carrier !== "india_post" || shipment.status !== "booking_pending") {
    return res.status(409).json({ message: "Only a waiting India Post request can go to the bot." });
  }

  let booking = (await courierBookingsOf(req.scope, [shipmentId])).get(shipmentId);
  if (booking) {
    const queued = await requeueNotBooked(req.scope, booking.id, booker, new Date());
    if (!queued) {
      return res.status(409).json({
        message: "This parcel may already be booked, so it will not be sent again. Confirm or cancel it.",
      });
    }
    if (queued.status === "queued") await queueCourierBooking(req.scope, queued);
    booking = queued;
  } else {
    // Asked for before bookings were recorded. One the bot tried then is never tried again.
    if (shipment.metadata?.auto_booking && shipment.metadata.auto_booking.status !== "failed") {
      return res.status(409).json({ message: "The bot already tried this parcel. Look in the India Post cart first." });
    }
    const asked = shipment.metadata?.manual_booking ?? {};
    // Refused here, not by the bot, when nobody measured it.
    const parcel = readParcel({ weightGrams: shipment.weight_grams, dimensionsCm: shipment.dimensions_cm });
    const ends = orderParcelEnds(req.scope, id, shipment.pickup_stock_location_id);
    const quotedPaise = offeredPricePaise(await priceParcel(ends, parcel));
    const { data: links } = await query.graph({
      entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
      fields: ["to_location", "stock_location.id"],
      filters: { inventory_orders_id: id },
    });
    const to = (links || []).find((l: any) => l?.to_location)?.stock_location?.id ?? null;
    const partnerId = asked.requested_by_partner_id ?? null;
    booking = await openCourierBooking(req.scope, {
      shipmentId,
      orderId: id,
      partnerId,
      requestedBy: (await actorEmail(req)) ?? null,
      quotedPaise,
      pickupDate: readPickupDate(null, booker.pickup, new Date()),
      cost: await orderCost(req.scope, data[0], to, partnerId),
    });
  }
  return res.status(202).json({ queued: booking.status === "queued", courier_booking: staffCourierBooking(booking) });
}
