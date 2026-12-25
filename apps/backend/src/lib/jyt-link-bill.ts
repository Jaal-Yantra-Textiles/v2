/**
 * #343 — courier bookings JYT made for a partner's dedicated instance
 * (`link_shipment`), as parcels on the partner's monthly bill.
 *
 * The sale happened on the instance, so JYT never held the buyer's shipping
 * charge: these always count as collected by the seller and go through the
 * same rules as own-account parcels (5 light parcels a month included, the
 * notice date, one bill per parcel). The row id stands in for the
 * fulfillment id, which is how a parcel is kept off a second bill.
 */
import type { BillShipment } from "./partner-bill"

export function linkShipmentsForBill(
  rows: any[],
  alreadyBilled: Set<string>
): BillShipment[] {
  return (rows || [])
    .filter(
      (r) =>
        r?.id &&
        r.status === "booked" &&
        r.amount != null &&
        Number.isFinite(Number(r.amount)) &&
        !alreadyBilled.has(String(r.id))
    )
    .map((r) => ({
      fulfillment_id: String(r.id),
      order_id: String(r.reference_id),
      display_id: null,
      amount: Number(r.amount),
      currency_code: String(r.currency_code || "inr").toLowerCase(),
      carrier: r.carrier ?? null,
      awb: r.awb ?? null,
      recorded_at: r.created_at ? new Date(r.created_at).toISOString() : null,
      weight_kg: Number(r.weight_grams) > 0 ? Number(r.weight_grams) / 1000 : null,
      collected_by: "seller" as const,
    }))
}
