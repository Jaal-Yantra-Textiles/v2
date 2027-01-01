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
  /**
   * Which rail this request for money is on. `stripe` = a card page on one of
   * JYT's own Stripe accounts (`stripe_account`: `main` or `au`), for a
   * partner who cannot pay a rupee link. Counted only after Stripe's signed
   * webhook, and the intent read back from Stripe, say it is paid.
   */
  provider: model.enum(["payu", "stripe"]).default("payu"),
  stripe_account: model.enum(["main", "au"]).nullable(),
  stripe_session_id: model.text().nullable(),
  stripe_payment_intent_id: model.text().nullable(),
  /** The card page, like `payu_link` for a rupee link. */
  stripe_url: model.text().nullable(),
  /**
   * The quote a card page was opened with, frozen when the page is made:
   * `amount` stays the rupees this payment settles on the bill, and the card
   * is charged `charged_amount` of `charge_currency` (`fx_rate` units of it
   * per rupee, the `fx_source` rate of `fx_rate_date`). The webhook counts the
   * payment only for exactly this currency and amount; after
   * `quote_expires_at` the page is void and a new quote is made.
   */
  charge_currency: model.text().nullable(),
  charged_amount: model.bigNumber().nullable(),
  fx_rate: model.float().nullable(),
  fx_rate_date: model.text().nullable(),
  fx_source: model.text().nullable(),
  quote_expires_at: model.dateTime().nullable(),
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
  {
    // One Stripe payment pays one thing.
    name: "IDX_inventory_purchase_bill_payment_stripe_intent_unique",
    on: ["stripe_payment_intent_id"],
    unique: true,
    where: "stripe_payment_intent_id IS NOT NULL AND deleted_at IS NULL",
  },
]);

export default PurchaseBillPayment;
