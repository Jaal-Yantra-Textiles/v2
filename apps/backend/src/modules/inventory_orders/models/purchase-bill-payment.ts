import { model } from "@medusajs/framework/utils";
import PurchaseBill from "./purchase-bill";

/**
 * #2732 S1b — one request for money against a purchase bill, and its outcome.
 *
 * `pending` until PayU confirms it (the webhook is never trusted on its own:
 * the transaction is re-verified with PayU first), then `paid`. A newer request
 * for the same step cancels an older pending one, so there is at most one open
 * link per bill.
 */
const PurchaseBillPayment = model.define("inventory_purchase_bill_payment", {
  id: model.id({ prefix: "pbpay" }).primaryKey(),
  kind: model.enum(["full", "deposit", "balance"]),
  amount: model.bigNumber(),
  /**
   * `waived` (founder 2026-12-23): JYT let this step go. The row stays as the
   * record; no money came in, so it is never counted as money we hold.
   */
  status: model.enum(["pending", "paid", "waived", "cancelled"]).default("pending"),
  payu_link: model.text().nullable(),
  payu_invoice: model.text().nullable(),
  payu_txnid: model.text().nullable(),
  paid_at: model.dateTime().nullable(),
  waived_at: model.dateTime().nullable(),
  /** The admin user (or API key) that waived it. */
  waived_by: model.text().nullable(),
  waived_reason: model.text().nullable(),
  bill: model.belongsTo(() => PurchaseBill, { mappedBy: "payments" }),
  metadata: model.json().nullable(),
}).indexes([
  {
    // One PayU transaction pays one thing: a txnid is never counted on two payments.
    name: "IDX_inventory_purchase_bill_payment_payu_txnid_unique",
    on: ["payu_txnid"],
    unique: true,
    where: "payu_txnid IS NOT NULL AND deleted_at IS NULL",
  },
]);

export default PurchaseBillPayment;
