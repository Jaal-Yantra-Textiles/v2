import { model } from "@medusajs/framework/utils"

/**
 * #3062 — a maker agreement: one item a JYT maker makes and ships for a
 * partner's dedicated instance, at a fixed rupee price per piece.
 *
 * The instance's own product carries only this row's id. The price the maker
 * is paid is read from HERE, never from what the instance sends: the link
 * body is the instance's word, and maker pay must not depend on it.
 */
const LinkMakerItem = model.define("link_maker_item", {
  id: model.id({ prefix: "lmi" }).primaryKey(),
  /** The instance partner who sells the item. */
  partner_id: model.text().index(),
  /** The JYT maker who makes and ships it. */
  maker_partner_id: model.text().index(),
  title: model.text(),
  /** What the maker is paid per piece, INR. */
  unit_price: model.bigNumber(),
  currency_code: model.text().default("inr"),
  /** The maker's stock location the parcel ships from. Null = the maker's home location. */
  from_location_id: model.text().nullable(),
  /** Packed weight of one piece. Decides whether a parcel can be one of the month's included ones. Null = unknown. */
  weight_grams: model.number().nullable(),
  /** Courier cost held per order until the real label cost is known, INR. */
  courier_estimate: model.bigNumber().nullable(),
  /**
   * Who pays the maker when the buyer's money did NOT come through JYT.
   * `partner` (the default): the seller pays the maker directly, outside JYT;
   * the maker books the label only once paid. `jyt`: the seller asked JYT to
   * pay, from their deposit. A buyer payment JYT itself holds always means
   * JYT pays, whatever this says.
   */
  paid_by: model.enum(["partner", "jyt"]).default("partner"),
  status: model.enum(["active", "paused"]).default("active"),
  metadata: model.json().nullable(),
})

export default LinkMakerItem
