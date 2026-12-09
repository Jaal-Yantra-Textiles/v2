import { model } from "@medusajs/framework/utils"

/**
 * A partner's monthly bill (#2732): what a partner on a paid plan owes JYT
 * for one calendar month.
 *
 * - `plan_amount`: the plan fee when the plan renews in this period
 *   (₹1,000 monthly; ₹10,000 in a yearly plan's renewal month only).
 * - `fees_amount`: the 15% commission on sales the partner collected on
 *   their OWN payment account (JYT-collected sales already net their fee
 *   inside the payout, so they never appear here).
 * - `discount_amount`: offers applied (free plan months, % off fees, …).
 * - `deducted_amount`: held back from what JYT owes the partner, recorded
 *   as a partner_credit (`credit_id`) that the next payout absorbs.
 * - `amount_due`: the rest, collected by PayU link (or mandate, later).
 *
 * `lines` is the itemised statement the partner sees; the totals are the
 * contract. One bill per partner per period (unique index).
 */
const PartnerBill = model.define("partner_bill", {
  id: model.id({ prefix: "ptbill" }).primaryKey(),
  partner_id: model.text(),
  period_start: model.dateTime(),
  period_end: model.dateTime(),
  currency_code: model.text().default("inr"),
  status: model.enum(["open", "paid", "void"]).default("open"),
  plan_amount: model.bigNumber(),
  fees_amount: model.bigNumber(),
  discount_amount: model.bigNumber(),
  deducted_amount: model.bigNumber(),
  amount_due: model.bigNumber(),
  lines: model.json(),
  subscription_id: model.text().nullable(),
  credit_id: model.text().nullable(),
  payment_url: model.text().nullable(),
  payment_reference: model.text().nullable(),
  sent_at: model.dateTime().nullable(),
  paid_at: model.dateTime().nullable(),
  metadata: model.json().nullable(),
}).indexes([
  { on: ["partner_id"] },
  { on: ["partner_id", "period_start"], unique: true, where: "deleted_at IS NULL" },
])

export default PartnerBill
