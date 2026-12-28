import { model } from "@medusajs/framework/utils"

/**
 * #3062 — the stand-in on JYT for the part of an instance's order that one
 * JYT maker ships. The order itself lives on the instance; everything on the
 * maker's side (alert, accept, label, payout) hangs off this row.
 *
 * One live row per (partner, instance order ref, maker): a repeat send from
 * the instance finds it instead of making a second.
 *
 * `awaiting_funds` → `released` (the maker can see it) → `accepted` →
 * `label_booked` → `shipped` → `delivered`. Only an order JYT pays the maker
 * waits for funds until the deposit covers what JYT is owed for it (maker
 * pay + courier when JYT pays the maker, the courier alone when the seller
 * pays the maker directly), and a maker never sees it while it waits.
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
    .enum(["awaiting_funds", "released", "accepted", "label_booked", "shipped", "delivered", "returned", "canceled"])
    .default("awaiting_funds"),
  /**
   * Who pays the maker for THIS order, decided when it is sent. `partner`:
   * the seller pays the maker directly and JYT owes the maker nothing (only
   * the courier cost is held and charged); the maker booking the label is their word
   * that they were paid in full (`maker_paid_confirmed_at`). `jyt`: paid from
   * the seller's deposit / the buyer payment JYT holds.
   */
  maker_paid_by: model.enum(["partner", "jyt"]).default("partner"),
  maker_paid_confirmed_at: model.dateTime().nullable(),
  /** Buyer's delivery address. */
  ship_to: model.json(),
  /** [{ item_id, title, quantity, unit_price, amount }] — prices copied from the agreements at send time. */
  lines: model.json(),
  /** Sum of the lines: what the maker is paid, INR. Fixed when the order is sent. */
  maker_pay: model.bigNumber(),
  /** Courier cost set aside until the real cost is known, INR. */
  courier_estimate: model.bigNumber(),
  /** Packed weight of the parcel from the agreements. Null = unknown. */
  weight_grams: model.number().nullable(),
  /**
   * One of the month's included parcels (light, and within the monthly count):
   * its courier cost is on JYT, nothing is held or charged for it.
   */
  courier_included: model.boolean().default(false),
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
  /** The maker (or JYT staff for them) said no. The order is `canceled`; this says why it was. */
  declined_at: model.dateTime().nullable(),
  decline_reason: model.text().nullable(),
  /**
   * The parcel came back. `rto`: the courier could not deliver and is taking
   * it back to the maker. `buyer_return`: the buyer sent it back after delivery.
   * The order is `returned`; the maker is not paid out for it until staff settle it.
   */
  returned_at: model.dateTime().nullable(),
  return_kind: model.enum(["rto", "buyer_return"]).nullable(),
  return_reason: model.text().nullable(),
  /** Staff decided what the return costs the seller and whether the maker keeps the pay. */
  return_settled_at: model.dateTime().nullable(),
  /** Return courier taken from the seller's deposit, INR. */
  return_charge: model.bigNumber().nullable(),
  /** The maker's pay went back to the seller's deposit: JYT owes the maker nothing for this order. */
  maker_pay_refunded: model.boolean().default(false),
  /**
   * Cash on delivery (#3062): what the courier collects from the buyer, in
   * rupees. The courier is on JYT's account, so that cash reaches JYT; it is
   * the seller's, and the `cod_paid_on_*` fields say when it was sent on.
   */
  cod_amount: model.bigNumber().nullable(),
  cod_paid_on_amount: model.bigNumber().nullable(),
  cod_paid_on_at: model.dateTime().nullable(),
  cod_payout_ref: model.text().nullable(),
  cod_paid_on_by: model.text().nullable(),
  /** JYT brought this cash-on-delivery sale: commission is kept from the cash. Staff set it. */
  cod_jyt_brought: model.boolean().default(false),
  /** The JYT referral code the buyer of a cash-on-delivery order arrived with, if one. Set once. */
  cod_jyt_ref: model.text().nullable(),
  cod_commission_amount: model.bigNumber().nullable(),
  /** `stock`: the seller buys pieces from the maker, sent to the seller's own address. No buyer. */
  purpose: model.enum(["buyer_order", "stock"]).default("buyer_order"),
  /**
   * A delivered stock order, taken in by the seller's server (set once: it is
   * what stops the pieces being added twice). `stock_added`: true when the
   * server added them to the product's stock by itself, false when it could
   * not tell where (`stock_note` says why, and the seller adds them by hand).
   */
  stock_received_at: model.dateTime().nullable(),
  stock_added: model.boolean().nullable(),
  stock_note: model.text().nullable(),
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
