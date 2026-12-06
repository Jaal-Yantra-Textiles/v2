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
  status: model.enum(["pending", "paid", "cancelled"]).default("pending"),
  payu_link: model.text().nullable(),
  payu_invoice: model.text().nullable(),
  payu_txnid: model.text().nullable(),
  paid_at: model.dateTime().nullable(),
  bill: model.belongsTo(() => PurchaseBill, { mappedBy: "payments" }),
  metadata: model.json().nullable(),
});

export default PurchaseBillPayment;
