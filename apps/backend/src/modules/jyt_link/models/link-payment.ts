import { model } from "@medusajs/framework/utils"

/**
 * #343 — one PayU payment JYT started for a partner's dedicated instance
 * (through the JYT link). The instance never holds a PayU key or salt.
 *
 * `txnid` is how a PayU webhook (which reaches JYT) is routed back to the
 * instance that started it, and how `/link/payu/verify` and `/refund` are
 * scoped: a txnid is looked up by (partner, txnid) only.
 *
 * `merchant` records whose PayU account took the money, decided exactly as on
 * JYT: the partner's own active PayU config if they have one, else JYT's.
 */
const LinkPayment = model.define("link_payment", {
  id: model.id({ prefix: "lpay" }).primaryKey(),
  partner_id: model.text().index(),
  instance_audience: model.text(),
  txnid: model.text().unique(),
  /** The instance's own reference (its payment session id). Returned on verify. */
  reference: model.text(),
  amount: model.bigNumber(),
  currency_code: model.text().default("inr"),
  merchant: model.enum(["partner", "jyt"]),
  /** partner_payment_config row used when merchant = partner. */
  partner_payment_config_id: model.text().nullable(),
  mode: model.text().default("test"),
  status: model.enum(["pending", "captured", "failed"]).default("pending"),
  mihpayid: model.text().nullable(),
  verified_amount: model.bigNumber().nullable(),
  verified_at: model.dateTime().nullable(),
  /** PayU refund requests made through the link: [{ amount, token, request_id, accepted, at }]. */
  refunds: model.json().nullable(),
  last_notified_at: model.dateTime().nullable(),
  /**
   * #3062 — when JYT's own PayU account took a buyer's money (`merchant: jyt`),
   * the seller is owed the rest of it. Set once, when staff record that it was
   * paid on: the amount sent, the gateway fee JYT kept, the bank reference.
   */
  seller_paid_amount: model.bigNumber().nullable(),
  seller_fee_amount: model.bigNumber().nullable(),
  seller_paid_at: model.dateTime().nullable(),
  seller_payout_ref: model.text().nullable(),
  seller_paid_by: model.text().nullable(),
  /** JYT brought this sale to the store: commission is kept on top of the gateway fee (founder, 2026-12-26). Staff set it. */
  jyt_brought: model.boolean().default(false),
  seller_commission_amount: model.bigNumber().nullable(),
  /** The JYT referral code the buyer arrived with, if one. Set once, by the store's server; it is what marked the sale. */
  jyt_ref: model.text().nullable(),
  metadata: model.json().nullable(),
})

export default LinkPayment
