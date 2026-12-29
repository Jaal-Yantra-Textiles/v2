/**
 * @route POST /admin/inventory-orders/:id/shipments/:shipmentId/manual-booking
 * @scope admin
 *
 * Complete a manual-carrier booking (India Post): the team has booked the
 * parcel on the carrier's side; this fills in the AWB, the tracking link and
 * the label on the partner's `booking_pending` shipment, moves it to
 * `created`, and the partner then sees them in their app.
 *
 * A parcel on JYT's India Post booker is confirmed here too: AWB and price may
 * then be left out (the bot's are used), and `cost_bearer` ("jyt" | "partner")
 * is needed when the records do not say who pays.
 *
 * multipart/form-data: awb (required), tracking_url?, notes?, and the label as
 * a PDF file in `files` (or `label_url` when it is already hosted).
 * Success: 200 -> { shipment }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";
import { actorEmail } from "../../../../../../../lib/actor-email";
import { confirmCourierBooking } from "../../../../../../../lib/courier-booking/settle";
import { courierBookingsOf } from "../../../../../../../lib/courier-booking/store";
import { completeManualInventoryShipment } from "../../../../../../../workflows/inventory_orders/manual-inventory-shipment";
import { uploadedLabelUrl } from "../../../../../../../workflows/inventory_orders/lib/store-label-pdf";

const bodySchema = z.object({
  awb: z.string().trim().optional().or(z.literal("").transform(() => undefined)),
  price: z.coerce.number().positive().max(100_000).optional().or(z.literal("").transform(() => undefined)),
  cost_bearer: z.enum(["jyt", "partner"]).optional().or(z.literal("").transform(() => undefined)),
  tracking_url: z.string().trim().url().optional().or(z.literal("").transform(() => undefined)),
  label_url: z.string().trim().url().optional().or(z.literal("").transform(() => undefined)),
  notes: z.string().trim().max(500).optional(),
});

export async function POST(
  req: AuthenticatedMedusaRequest & { files?: Express.Multer.File[] },
  res: MedusaResponse
) {
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid request body", details: parsed.error.issues });
  }
  const body = parsed.data;

  const found = (await courierBookingsOf(req.scope, [req.params.shipmentId])).get(req.params.shipmentId);
  const booking = found?.inventory_order_id === req.params.id ? found : undefined;
  const awb = body.awb ?? booking?.article_number;
  if (!awb) return res.status(400).json({ message: "An AWB is required" });

  try {
    const labelUrl = (await uploadedLabelUrl(req.scope, awb, req.files)) ?? body.label_url;
    const actingEmail = await actorEmail(req);
    if (booking) {
      const confirmed = await confirmCourierBooking(req.scope, {
        bookingId: booking.id,
        awb,
        price: body.price,
        costBearer: body.cost_bearer,
        trackingUrl: body.tracking_url,
        labelUrl,
        notes: body.notes,
        actingEmail,
      });
      return res.status(200).json({ shipment: confirmed.shipment });
    }
    const shipment = await completeManualInventoryShipment(req.scope, {
      orderId: req.params.id,
      shipmentId: req.params.shipmentId,
      awb,
      trackingUrl: body.tracking_url,
      labelUrl,
      notes: body.notes,
      actingEmail,
    });
    return res.status(200).json({ shipment });
  } catch (err: any) {
    const type = err?.type;
    if (type === MedusaError.Types.NOT_FOUND) return res.status(404).json({ message: err.message });
    if (type === MedusaError.Types.NOT_ALLOWED) return res.status(409).json({ message: err.message });
    if (type === MedusaError.Types.INVALID_DATA) return res.status(400).json({ message: err.message });
    throw err;
  }
}
