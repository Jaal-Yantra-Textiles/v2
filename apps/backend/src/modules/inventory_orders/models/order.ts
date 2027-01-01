import { model } from "@medusajs/framework/utils";
import OrderLine from "./orderline";
import OrderCharge from "./order-charge";
import OrderChange from "./order-change";
import PurchaseBill from "./purchase-bill";
import QualityCheck from "./quality-check";

const InventoryOrder = model.define("inventory_orders", {
  id: model.id({prefix: 'inv_order'}).primaryKey(),
  quantity: model.float(),
  total_price: model.bigNumber(),
  // #778 H9 — the order's currency. Previously absent: the dual-write to the
  // unified order assumed INR (currency_assumed:true). Defaults to "inr" for
  // back-compat; the dual-write now uses this instead of guessing.
  currency_code: model.text().default("inr"),
  status: model.enum([
    "Pending",
    "Processing",
    // #790 — goods packed/ready to hand to the carrier, before the shipment/AWB
    // is created. Sits between Processing and Shipped in the lifecycle.
    "Ready for Delivery",
    "Shipped",
    "Delivered",
    "Cancelled",
    "Partial"
  ]).default("Pending"),
  expected_delivery_date: model.dateTime().nullable(),
  order_date: model.dateTime().nullable(),
  orderlines: model.hasMany(() => OrderLine),
  /**
   * Amounts that are not goods — tax, shipping, a discount or a write-off
   * (#1737). ⚠️ `total_price` above stays GOODS; the payable ceiling is derived
   * from both in `lib/order-charges.ts`, never by folding them together.
   */
  charges: model.hasMany(() => OrderCharge),
  /** Partner-proposed revisions awaiting admin approval (#1752). */
  changes: model.hasMany(() => OrderChange),
  /**
   * #2732 S1c — our quality checks on a producer's purchase, newest last.
   * The latest decides whether the supplier may bill (`lib/quality-check.ts`).
   */
  quality_checks: model.hasMany(() => QualityCheck),
  metadata: model.json().nullable(),
  shipping_address: model.json().nullable(),
  is_sample: model.boolean().default(false),
  // Cancellation audit (#778 C4). Typed columns rather than metadata, because
  // these are load-bearing state that must survive later metadata replacements.
  cancelled_at: model.dateTime().nullable(),
  cancellation_reason: model.text().nullable(),
  cancelled_by: model.text().nullable(),
  /**
   * #780 H7c — the workflow transaction id that currently owns this order's
   * partner assignment, or null when unassigned.
   *
   * This is the claim a `send-to-partner` run takes atomically before it
   * creates any task or messages the partner. A typed column rather than
   * metadata for the same reason as the cancellation audit above: it is
   * load-bearing state that must survive a later metadata replacement.
   *
   * The cross-partner case was never the hole — `Link.create` already refuses
   * a second partner for one order (the singular-side uniqueness behind
   * #1775). What this closes is two concurrent sends to the SAME partner,
   * where the duplicate link is a silent no-op and both runs went on to
   * duplicate the tasks, the partner notification, and the workflow.
   */
  partner_assignment_id: model.text().nullable(),
  /**
   * When the supplier is paid (#2315). `on_receipt` — nothing is billable until
   * goods are received — is the default for every order, old and new.
   * `advance` lets `advance_percent` of the payable ceiling be billed before
   * any receipt. The arithmetic lives in `lib/payment-terms.ts` and nowhere
   * else, so the payable offer and the submit guard cannot disagree.
   */
  payment_terms: model.enum(["on_receipt", "advance"]).default("on_receipt"),
  /** 1–100. Read only when `payment_terms` is `advance`. */
  advance_percent: model.number().nullable(),
  /**
   * #2732 — the partner who is BUYING (a producer). Null = we (JYT) are the
   * buyer, which is every order created before #2732 and every admin order.
   * A typed column, not metadata: it decides who may read the order's prices,
   * who pays, and (later slices) whose ledger is credited.
   */
  buyer_partner_id: model.text().nullable(),
  /**
   * #2732 — the supplier the producer CHOSE, recorded at create. The
   * partner↔inventory_order link (the supplier the order was SENT to) is only
   * written when the order is sent after payment, so an unpaid order never
   * reaches the supplier's screen. Once sent, the link is the truth and the
   * send must match this.
   */
  supplier_partner_id: model.text().nullable(),
  /**
   * #2732 S1b — the bill the producer pays this purchase on. Null for every
   * order we buy, and for a purchase not yet put on a bill.
   */
  bill: model.belongsTo(() => PurchaseBill, { mappedBy: "orders" }).nullable(),
  /**
   * #2732 S1c-b — set on a replacement: the purchase that failed our quality
   * check and that this one replaces (same bill, same money, another supplier).
   * Following it back gives the try number; we stop after two.
   */
  replaces_order_id: model.text().nullable(),
  /**
   * #3062 slice 3 — a producer's purchase delivered STRAIGHT to a maker
   * working one of the producer's jobs (Woven → maker B), not to the
   * producer's own warehouse. The maker counts it in; the producer still owns
   * it, and it is set aside for `for_production_run_id` once counted.
   * Typed columns, not metadata: they decide who may receive the goods and
   * which run the stock is held for.
   */
  deliver_to_partner_id: model.text().nullable(),
  for_production_run_id: model.text().nullable(),
  /**
   * Clubbed price — set while an unpaid purchase sits on a shared bill with a
   * maker's job: the bill it was on (null = none yet) and the warehouse it was
   * going to. `origin_location_id` non-null marks a purchase clubbing re-pointed
   * at the maker; both are put back if the acceptance is withdrawn.
   */
  origin_bill_id: model.text().nullable(),
  origin_location_id: model.text().nullable(),
  /**
   * Where a producer's purchase is dropped. `later` = paid for, but the buyer
   * has not said where it goes: the order has NO destination warehouse and the
   * supplier may not ship it. Null = an order from before this choice existed.
   * `drop_design_id` is the buyer's design the fabric is for (its makers are
   * the ones that can be chosen). `drop_ship_started_at` is set by the first
   * ship action of the supplier; from then on the place cannot change.
   */
  drop_choice: model.enum(["own_warehouse", "maker", "later"]).nullable(),
  drop_decided_at: model.dateTime().nullable(),
  drop_design_id: model.text().nullable(),
  drop_ship_started_at: model.dateTime().nullable(),
  /**
   * JYT's margin on a producer's purchase from a supplier partner, in basis
   * points of the goods, frozen at purchase (see lib/buyer-fee.ts). The buyer
   * pays goods + this; the supplier is owed the goods. Null = no fee (every
   * order before this, and every order that is not such a purchase).
   */
  jyt_fee_bps: model.number().nullable(),
}).cascades({
  delete: ['orderlines']
});

export default InventoryOrder;
