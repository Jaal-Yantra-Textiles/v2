import { model } from "@medusajs/framework/utils";
import PurchaseBill from "./purchase-bill";

/**
 * #2990 — JYT's own material on a producer's bill.
 *
 * A producer attaches fabric JYT holds to their design. The line is the price
 * (frozen at attach: unit cost, fee, GST, each kept apart), the hold on the
 * stock, and where the fabric is on its way to the maker.
 *
 * `claiming` → `awaiting_payment` (prepaid) or `active` (on account, or paid)
 * → `lapsed` (unpaid past `expires_at`) · `cancelled` (withdrawn).
 * `claiming` exists only between the row being written and the stock claim
 * being won under the row lock; it holds nothing.
 *
 * Ids point into other modules as plain text, like a bill job.
 */
const PurchaseBillMaterial = model.define("inventory_purchase_bill_material", {
  id: model.id({ prefix: "pbmat" }).primaryKey(),
  design_id: model.text(),
  producer_partner_id: model.text(),
  inventory_item_id: model.text(),
  raw_material_id: model.text().nullable(),
  title: model.text().nullable(),
  /** The material's own unit (Meter, Kilogram, ...). Quantities are in it. */
  unit: model.text().nullable(),
  /** `jyt_location`: stock at a JYT warehouse. `earmark`: JYT stock already at a partner's warehouse, held for this producer. */
  source: model.enum(["jyt_location", "earmark"]),
  earmark_id: model.text().nullable(),
  /** Where the held stock is NOW: the JYT warehouse, then the maker's once counted in. */
  location_id: model.text(),
  maker_partner_id: model.text().nullable(),
  quantity: model.bigNumber(),
  /** The maker's count (or an admin's override). Null until counted. */
  accepted_quantity: model.bigNumber().nullable(),
  /** Null: attached by the old code, so `quantity` was added to the design's metres per piece. See lib/jyt-material-metres.ts. */
  planned_total_added: model.boolean().nullable(),
  /** What consumption has taken off this line's stock so far. */
  consumed_quantity: model.bigNumber().nullable(),
  /** What the producer pays per unit, before fee and GST; the pack price when whole packs were taken. */
  unit_cost: model.bigNumber(),
  /** Whole packs only: the normal price per unit, and the pack terms, frozen at attach. */
  list_unit_cost: model.bigNumber().nullable(),
  pack_size: model.float().nullable(),
  pack_discount_percent: model.float().nullable(),
  /** The supplier gave the discount: JYT owes that much less for these packs. */
  pack_discount_from_supplier: model.boolean().nullable(),
  /** JYT's fee on the material cost, basis points, frozen at attach. */
  fee_bps: model.number(),
  gst_bps: model.number(),
  cost_amount: model.bigNumber(),
  fee_amount: model.bigNumber(),
  gst_amount: model.bigNumber(),
  /** Freight to the maker: the producer's share of it (half, founder 2026-12-21), no fee. Added by an admin. */
  freight_amount: model.bigNumber().nullable(),
  /** The full freight JYT actually paid. `freight_actual_amount - freight_amount` is what JYT absorbed. */
  freight_actual_amount: model.bigNumber().nullable(),
  /** The producer's share of the freight, as agreed when this was attached. NULL = attached before that: half. */
  freight_producer_share: model.float().nullable(),
  /** cost + fee + GST in whole rupees: what this line put on the bill. */
  amount: model.bigNumber(),
  terms: model.enum(["prepaid", "on_account"]),
  status: model
    .enum(["claiming", "awaiting_payment", "active", "lapsed", "cancelled", "closed"])
    .default("claiming"),
  /** Our hold on the stock (a Medusa reservation). Null for an earmark line: the earmark holds it. */
  reservation_id: model.text().nullable(),
  /** Prepaid only: the unpaid hold lapses then. */
  expires_at: model.dateTime().nullable(),
  /** The material transfer taking the fabric to the maker. */
  transfer_id: model.text().nullable(),
  received_at: model.dateTime().nullable(),
  /** The incoming check: `{ counted, damaged, photos, notes, by, by_type, at, history: [...] }`. */
  receipt: model.json().nullable(),
  /** Billed quantity the maker did not accept; for JYT to resolve. */
  shortfall_quantity: model.bigNumber().nullable(),
  shortfall_status: model.enum(["open", "resolved"]).nullable(),
  /**
   * `closed` after the run: what was not cut went back to JYT
   * (`leftover_quantity`, now held as JYT's under `leftover_earmark_id`).
   * The producer still pays for what was attached: no credit for leftover.
   */
  leftover_quantity: model.bigNumber().nullable(),
  leftover_earmark_id: model.text().nullable(),
  closed_at: model.dateTime().nullable(),
  /** A free replacement of fabric that failed JYT's quality check: the line it replaces. */
  replaces_line_id: model.text().nullable(),
  bill: model.belongsTo(() => PurchaseBill, { mappedBy: "materials" }),
  /** The line's own bill, while it sits on a shared one with a maker's job: it goes back there if the acceptance is withdrawn. */
  origin_bill_id: model.text().nullable(),
  /** Taken for this answer's sample. From cloth already at that maker (`earmark`) there is no 3 metre minimum. */
  for_sample_response_id: model.text().nullable(),
  metadata: model.json().nullable(),
});

export default PurchaseBillMaterial;
