import { model } from "@medusajs/framework/utils"

/**
 * #343 — one courier booking JYT made on its own carrier account for a
 * partner's dedicated instance (through the JYT link).
 *
 * The order itself lives on the instance, so JYT has no order and no
 * `partner_fee` row to hang the cost on. This row is the record instead:
 *   - it scopes the parcel to its partner (track / label / cancel look the
 *     AWB up by partner, so one instance can never touch another's parcel);
 *   - it carries the courier cost, which the monthly partner bill reads
 *     (lib/partner-bill-run.ts), the same way it reads `partner_fee`
 *     shipping charges for parcels on JYT orders.
 */
const LinkShipment = model.define("link_shipment", {
  id: model.id({ prefix: "lshp" }).primaryKey(),
  partner_id: model.text().index(),
  /** The registry audience of the instance that asked. */
  instance_audience: model.text(),
  /** The instance's own reference (its order / fulfillment id). One live booking per reference. */
  reference_id: model.text(),
  carrier: model.text(),
  awb: model.text().index().nullable(),
  /** b2c | b2b, as the lane router decided on JYT. */
  lane: model.text().nullable(),
  /** The partner stock location the parcel ships from. */
  from_location_id: model.text(),
  weight_grams: model.number().nullable(),
  /** What JYT's courier account is charged, in `currency_code`. Null = unknown. */
  amount: model.bigNumber().nullable(),
  currency_code: model.text().default("inr"),
  tracking_url: model.text().nullable(),
  label_url: model.text().nullable(),
  /** Passed back to the carrier for track / label / cancel. */
  provider_refs: model.json().nullable(),
  status: model.enum(["booked", "canceled"]).default("booked"),
  last_tracking_status: model.text().nullable(),
  /**
   * Cash on delivery: what the courier collects from the buyer for this
   * parcel, on JYT's account. JYT holds it once `delivered_at` is set, and
   * owes it to the seller; the `cod_*` fields below say when it was sent on.
   * The same fields, with the same meaning, as on `link_maker_order`.
   */
  cod_amount: model.bigNumber().nullable(),
  /** The carrier handed the parcel to the BUYER. Never set for one coming back. */
  delivered_at: model.dateTime().nullable(),
  cod_paid_on_amount: model.bigNumber().nullable(),
  cod_paid_on_at: model.dateTime().nullable(),
  cod_payout_ref: model.text().nullable(),
  cod_paid_on_by: model.text().nullable(),
  cod_jyt_brought: model.boolean().default(false),
  cod_jyt_ref: model.text().nullable(),
  cod_commission_amount: model.bigNumber().nullable(),
  canceled_at: model.dateTime().nullable(),
  metadata: model.json().nullable(),
})

export default LinkShipment
