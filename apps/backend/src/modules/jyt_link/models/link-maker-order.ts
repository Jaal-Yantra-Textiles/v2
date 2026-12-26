import { model } from "@medusajs/framework/utils"

/**
 * #3062 — the stand-in on JYT for the part of an instance's order that one
 * JYT maker ships. The order itself lives on the instance; everything on the
 * maker's side (alert, accept, label, payout) hangs off this row.
 *
 * One live row per (partner, instance order ref, maker): a repeat send from
 * the instance finds it instead of making a second.
 *
 * `awaiting_funds` → `released` (the partner's deposit covers it; the maker
 * can see it) → `accepted` → `label_booked` → `shipped` → `delivered`.
 * A maker never sees an `awaiting_funds` row: paid, or it does not ship.
 */
const LinkMakerOrder = model.define("link_maker_order", {
  id: model.id({ prefix: "lmo" }).primaryKey(),
  partner_id: model.text().index(),
  instance_audience: model.text(),
  /** The instance's own order id. */
  reference_id: model.text(),
  /** The instance's order number, for people to read. */
  display_ref: model.text().nullable(),
  maker_partner_id: model.text().index(),
  status: model
    .enum(["awaiting_funds", "released", "accepted", "label_booked", "shipped", "delivered", "canceled"])
    .default("awaiting_funds"),
  /** Buyer's delivery address. */
  ship_to: model.json(),
  /** [{ item_id, title, quantity, unit_price, amount }] — prices copied from the agreements at send time. */
  lines: model.json(),
  /** Sum of the lines: what the maker is paid, INR. Fixed when the order is sent. */
  maker_pay: model.bigNumber(),
  /** Courier cost set aside until the real cost is known, INR. */
  courier_estimate: model.bigNumber(),
  /** What this order holds from the partner's deposit while it is open (0 while awaiting funds). */
  held_amount: model.bigNumber(),
  /** What was finally taken from the deposit, set when it ships. */
  charged_amount: model.bigNumber().nullable(),
  from_location_id: model.text().nullable(),
  carrier: model.text().nullable(),
  awb: model.text().index().nullable(),
  tracking_url: model.text().nullable(),
  released_at: model.dateTime().nullable(),
  accepted_at: model.dateTime().nullable(),
  shipped_at: model.dateTime().nullable(),
  delivered_at: model.dateTime().nullable(),
  canceled_at: model.dateTime().nullable(),
  metadata: model.json().nullable(),
}).indexes([
  {
    name: "IDX_link_maker_order_partner_ref_maker_unique",
    on: ["partner_id", "reference_id", "maker_partner_id"],
    unique: true,
    where: "deleted_at IS NULL",
  },
])

export default LinkMakerOrder
