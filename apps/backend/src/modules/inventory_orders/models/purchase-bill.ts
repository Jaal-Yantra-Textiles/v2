import { model } from "@medusajs/framework/utils";
import InventoryOrder from "./order";
import PurchaseBillPayment from "./purchase-bill-payment";
import PurchaseBillAdjustment from "./purchase-bill-adjustment";
import PurchaseBillJob from "./purchase-bill-job";
import PurchaseBillMaterial from "./purchase-bill-material";

/**
 * #2732 S1b — what a producer partner pays US for one or more purchases.
 *
 * A producer buys materials from several suppliers for one design; the founder
 * wants ONE bill and ONE payment that sends every order out together. So the
 * money attaches here, never to an order:
 *
 * - `orders` — the purchases on this bill (inventory orders whose buyer is
 *   `buyer_partner_id`). A plain purchase is a bill with one order.
 * - `total` — the sum of each order's payable ceiling (goods + charges) when
 *   the bill was made. Frozen: a later order edit does not silently change what
 *   the producer was asked to pay.
 * - `payment_mode` — `full`, or `deposit` (`deposit_pct` now, the balance later).
 *
 * The suppliers are credited per ORDER, after receipt and our quality check
 * (S1c) — never from here directly.
 */
const PurchaseBill = model.define("inventory_purchase_bill", {
  id: model.id({ prefix: "pbill" }).primaryKey(),
  buyer_partner_id: model.text(),
  currency_code: model.text().default("inr"),
  total: model.bigNumber(),
  payment_mode: model.enum(["full", "deposit"]),
  /** 1–99. Read only when `payment_mode` is `deposit`. */
  deposit_pct: model.number().nullable(),
  /**
   * Clubbed price (founder 2026-12-29) — a bill holding fabric AND a maker's
   * job. What must be in before anything on it goes out, frozen in whole
   * rupees: all of the fabric plus the deposit share of the making (or the
   * whole bill in `full` mode). Null = an ordinary bill, `deposit_pct` rules.
   */
  first_payment_amount: model.number().nullable(),
  /**
   * Set when the fabric on this unpaid bill moved onto another bill. This one
   * is then `cancelled`; money that still lands on its old link belongs there.
   */
  merged_into_bill_id: model.text().nullable(),
  /**
   * `awaiting_payment` → `deposit_paid` (deposit mode) → `paid`.
   * Derived from the payments by `nextBillStatus`; never set by hand.
   */
  status: model
    .enum(["awaiting_payment", "deposit_paid", "paid", "cancelled"])
    .default("awaiting_payment"),
  orders: model.hasMany(() => InventoryOrder, { mappedBy: "bill" }),
  payments: model.hasMany(() => PurchaseBillPayment, { mappedBy: "bill" }),
  /** #2732 S1c-b — credits (lower what is owed) and refunds (money sent back). */
  adjustments: model.hasMany(() => PurchaseBillAdjustment, { mappedBy: "bill" }),
  /** #2753 S2e — makers' jobs (accepted estimates) billed here. */
  jobs: model.hasMany(() => PurchaseBillJob, { mappedBy: "bill" }),
  /** #2990 — JYT's own materials attached to a design, billed here. */
  materials: model.hasMany(() => PurchaseBillMaterial, { mappedBy: "bill" }),
  /**
   * Founder 2026-12-28 — set when the producer's transit-loss credit covers
   * everything owed (status `paid`, no money asked); cleared if that credit is
   * withdrawn and money is owed again.
   */
  paid_by_credit_at: model.dateTime().nullable(),
  /** Whole rupees of `total` that are courier cost. The maker's pay never waits for these. */
  courier_rupees: model.number().nullable(),
  metadata: model.json().nullable(),
});

export default PurchaseBill;
