import { model } from "@medusajs/framework/utils"

/**
 * Store credit spent on one order: one row per grant per order.
 *
 * This is the record the payout code reads. `funded_by` says whose money the
 * credit was, `store_partner_id` whose store it was spent in, and
 * `jyt_owes_partner_amount` is what JYT must pay that partner because the
 * buyer's payment went to the partner's own account and JYT's credit covered
 * part of the order.
 */
const StoreCreditRedemption = model
  .define("store_credit_redemption", {
    id: model.id({ prefix: "scred" }).primaryKey(),
    grant_id: model.text(),
    order_id: model.text(),
    cart_id: model.text().nullable(),
    customer_id: model.text().nullable(),
    currency_code: model.text(),
    /** Credit spent on the order, major units of `currency_code`. */
    amount: model.bigNumber(),
    scope: model.enum(["network", "partner"]),
    funded_by: model.enum(["jyt", "partner"]),
    /** The partner who gave a partner credit (null for network credit). */
    grant_partner_id: model.text().nullable(),
    /** The partner whose store the order was placed in. Null = one of JYT's own stores. */
    store_partner_id: model.text().nullable(),
    /** Whose account the buyer's payment went into. */
    collected_by: model.enum(["jyt", "seller"]).default("jyt"),
    /** JYT's credit spent in a store that collected its own payment: JYT owes the partner this. 0 otherwise. */
    jyt_owes_partner_amount: model.bigNumber(),
    /** Given back to the grant after the order was cancelled. Null = nothing given back. */
    restored_amount: model.bigNumber().nullable(),
    restored_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["order_id", "grant_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["grant_id"], where: "deleted_at IS NULL" },
    { on: ["store_partner_id"], where: "deleted_at IS NULL" },
  ])

export default StoreCreditRedemption
