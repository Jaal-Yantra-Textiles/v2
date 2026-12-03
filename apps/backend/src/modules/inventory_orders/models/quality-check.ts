import { model } from "@medusajs/framework/utils";
import Order from "./order";

/**
 * #2732 S1c — our quality check on goods a PRODUCER partner bought.
 *
 * A producer pays us; we pay the supplier only after the goods arrive AND pass
 * our check (manual inspection and photos). Every decision is a row, never an
 * overwrite: a re-check after a replacement is its own row, and the latest row
 * is what the supplier's billing reads (`lib/quality-check.ts`).
 *
 * - `passed` — the supplier may bill the order.
 * - `failed` + `partial_credit` — goods kept; the supplier may bill the order
 *   less `credit_amount`, which goes back to the producer.
 * - `failed` + `replace` — goods go back to the weaver; the supplier bills
 *   nothing and we buy again from another supplier with the same money (S1c-b).
 *
 * Our own orders (no `buyer_partner_id`) never need one.
 */
const QualityCheck = model.define("inventory_order_quality_check", {
  id: model.id({ prefix: "invqc" }).primaryKey(),
  result: model.enum(["passed", "failed"]),
  outcome: model.enum(["replace", "partial_credit"]).nullable(),
  /** Only with `partial_credit`: what the supplier is NOT paid, in the order currency. */
  credit_amount: model.bigNumber().nullable(),
  notes: model.text().nullable(),
  /** Photo urls from the inspection. */
  photos: model.json().nullable(),
  /**
   * #2732 S1c — what a "failed + replace" check took out of the PRODUCER's
   * warehouse (the goods go back to the weaver), so a later change of decision
   * puts back exactly that and never more:
   * `{ location_id, removed: [{ inventory_item_id, quantity }], restored_at }`.
   * Null when the check moved no stock.
   */
  stock_moves: model.json().nullable(),
  /** The admin who decided. */
  decided_by: model.text().nullable(),
  inventory_orders: model.belongsTo(() => Order, { mappedBy: "quality_checks" }),
  metadata: model.json().nullable(),
});

export default QualityCheck;
