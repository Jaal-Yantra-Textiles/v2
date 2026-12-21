import { model } from "@medusajs/framework/utils";

/**
 * #2990 — JYT's stock standing at a PARTNER's warehouse, held for one producer.
 *
 * JYT buys fabric from a supplier straight into the maker's warehouse (an
 * ordinary inventory order). The level then sits at the maker's location and
 * reads like the maker's own cloth. This row says otherwise: it is JYT's until
 * billed, and only `held_for_partner_id` may attach it to a design.
 *
 * While `active` it carries one reservation for the whole quantity, so the
 * stock is in nobody's "available"; it is left out of the maker's "Sell to
 * other partners" and never offered to another producer.
 */
const MaterialEarmark = model.define("inventory_material_earmark", {
  id: model.id({ prefix: "mearm" }).primaryKey(),
  inventory_item_id: model.text(),
  location_id: model.text(),
  /** The partner whose warehouse it stands in. */
  holder_partner_id: model.text().nullable(),
  /**
   * The producer it is held for. NULL = held for nobody: JYT's own stock at
   * a partner's warehouse (leftover after a run). Offered to no producer,
   * not the partner's to sell; an admin moves it or releases it.
   */
  held_for_partner_id: model.text().nullable(),
  /** Optional: only for this design. */
  held_for_design_id: model.text().nullable(),
  quantity: model.bigNumber(),
  /** What JYT paid per unit, when it differs from the material's listed cost. */
  unit_cost: model.bigNumber().nullable(),
  status: model.enum(["active", "released"]).default("active"),
  reservation_id: model.text().nullable(),
  source_inventory_order_id: model.text().nullable(),
  note: model.text().nullable(),
  created_by: model.text().nullable(),
  released_at: model.dateTime().nullable(),
  metadata: model.json().nullable(),
});

export default MaterialEarmark;
