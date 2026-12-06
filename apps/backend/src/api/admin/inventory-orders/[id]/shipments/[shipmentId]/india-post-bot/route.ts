/**
 * @route POST /admin/inventory-orders/:id/shipments/:shipmentId/india-post-bot
 * @scope admin
 *
 * Hand a waiting India Post request to the booking bot, or retry after a failed
 * or unknown attempt. Queues the booking (~75 s) and answers 202 straight away;
 * the result lands on the shipment (`metadata.auto_booking`) and the timeline.
 *
 * A retry makes a NEW real booking. After an `unknown` attempt, check the India
 * Post portal's pending references first.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { INDIA_POST_AUTO_BOOK_EVENT, readIndiaPostProxyConfig } from "../../../../../../../workflows/inventory_orders/lib/india-post-proxy";

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const { id, shipmentId } = req.params;
  if (!readIndiaPostProxyConfig()) {
    return res.status(409).json({ message: "The India Post bot is not configured on this server." });
  }
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: ["id", "inventory_shipments.id", "inventory_shipments.carrier", "inventory_shipments.status", "inventory_shipments.metadata"],
    filters: { id },
  });
  const shipment = ((data?.[0]?.inventory_shipments || []) as any[]).find((s) => s?.id === shipmentId);
  if (!shipment) {
    return res.status(404).json({ message: `Shipment ${shipmentId} is not on inventory order ${id}` });
  }
  if (shipment.carrier !== "india_post" || shipment.status !== "booking_pending") {
    return res.status(409).json({ message: "Only a waiting India Post request can go to the bot." });
  }
  if (shipment.metadata?.auto_booking?.status === "running") {
    return res.status(409).json({ message: "The bot is already booking this parcel." });
  }
  if (shipment.metadata?.auto_booking?.status === "booked") {
    return res.status(409).json({
      message: `The bot already booked AWB ${shipment.metadata.auto_booking.article_number}. Pay it, then complete the booking with the label.`,
    });
  }

  let actingEmail: string | undefined;
  try {
    const actorId = (req as any).auth_context?.actor_id;
    if (actorId) actingEmail = (await (req.scope.resolve(Modules.USER) as any).retrieveUser(actorId))?.email;
  } catch {
    /* recorded as the bot */
  }
  const eventBus: any = req.scope.resolve(Modules.EVENT_BUS);
  await eventBus.emit({
    name: INDIA_POST_AUTO_BOOK_EVENT,
    data: { order_id: id, shipment_id: shipmentId, retry: true, acting_email: actingEmail },
  });
  return res.status(202).json({ queued: true, shipment_id: shipmentId });
}
