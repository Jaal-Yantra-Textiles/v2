import { model } from "@medusajs/framework/utils"

/**
 * Store credit given to ONE customer, with the scope it may be spent in.
 *
 * The money itself sits in the loyalty plugin: every grant owns one plugin
 * `store_credit_account` (`account_id`) that has no customer on it, and what
 * is left of the grant is that account's ledger balance. Nothing here stores
 * a "remaining" figure, so the two can never disagree.
 *
 * Why one account per grant: the plugin keeps a single balance per customer
 * per currency and has no idea which store it is for. Mixed into that one
 * balance, a partner's ₹500 would be spendable anywhere. A separate account
 * per grant keeps "whose store" and "who pays" on the row that holds the
 * money (founder, 2026-12-23).
 */
const StoreCreditGrant = model
  .define("store_credit_grant", {
    id: model.id({ prefix: "scgrant" }).primaryKey(),
    /** The customer row the credit was given to. */
    customer_id: model.text(),
    /**
     * The address it was given to, lower case. A customer who later signs in
     * by emailed code gets a NEW customer row; the verified address is what
     * still finds their credit.
     */
    customer_email: model.text(),
    currency_code: model.text(),
    /** What was given, in major units. What is left is the account balance. */
    amount: model.bigNumber(),
    /** `network` = JYT's own store and every partner store that accepts it. `partner` = that partner's store only. */
    scope: model.enum(["network", "partner"]),
    /** The partner whose store it is for. Set exactly when `scope` is `partner`. */
    partner_id: model.text().nullable(),
    /** Who pays for it when it is spent. */
    funded_by: model.enum(["jyt", "partner"]),
    /** The plugin `store_credit_account` holding this grant's money. */
    account_id: model.text(),
    /** Shown to the customer in the email. */
    note: model.text().nullable(),
    created_by: model.text().nullable(),
    created_by_type: model.enum(["admin", "partner"]).default("admin"),
    /** Null = never expires. */
    expires_at: model.dateTime().nullable(),
    voided_at: model.dateTime().nullable(),
    voided_by: model.text().nullable(),
    void_reason: model.text().nullable(),
    /** What was still unspent when it was voided. */
    voided_amount: model.bigNumber().nullable(),
    /** When the customer was emailed about it. Null = never told by us. */
    email_sent_at: model.dateTime().nullable(),
    /**
     * The giver's own retry key, prefixed with who gave it. A second give with
     * the same key returns this grant instead of creating another.
     */
    idempotency_key: model.text().nullable(),
  })
  .indexes([
    { on: ["account_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["customer_id"], where: "deleted_at IS NULL" },
    { on: ["customer_email"], where: "deleted_at IS NULL" },
    { on: ["partner_id"], where: "deleted_at IS NULL" },
    { on: ["idempotency_key"], unique: true, where: "idempotency_key IS NOT NULL AND deleted_at IS NULL" },
  ])

export default StoreCreditGrant
