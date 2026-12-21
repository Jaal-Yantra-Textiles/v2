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
  /** What consumption has taken off this line's stock so far. */
  consumed_quantity: model.bigNumber().nullable(),
  unit_cost: model.bigNumber(),
  /** JYT's fee on the material cost, basis points, frozen at attach. */
  fee_bps: model.number(),
  gst_bps: model.number(),
  cost_amount: model.bigNumber(),
  fee_amount: model.bigNumber(),
  gst_amount: model.bigNumber(),
  /** Freight to the maker at actual cost, no fee. Added by an admin. */
  freight_amount: model.bigNumber().nullable(),
  /** cost + fee + GST in whole rupees: what this line put on the bill. */
  amount: model.bigNumber(),
  terms: model.enum(["prepaid", "on_account"]),
  status: model
    .enum(["claiming", "awaiting_payment", "active", "lapsed", "cancelled"])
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
  bill: model.belongsTo(() => PurchaseBill, { mappedBy: "materials" }),
  metadata: model.json().nullable(),
});

export default PurchaseBillMaterial;
