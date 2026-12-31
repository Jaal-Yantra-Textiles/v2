import { model } from "@medusajs/framework/utils"

import PartnerQuoteEnquiry from "./partner-quote-enquiry"

/**
 * The refundable deposit on a buying request from a shop (#2984).
 *
 * The money itself is an ordinary Medusa payment on `payment_collection_id`.
 * This row says what the money is FOR and what became of it:
 *
 *   awaiting_payment → held → credited           (they bought: taken off the order)
 *                           ↘ refunding → refunded | refund_failed
 *
 * 🔴 `held` is written only after reading a captured payment from the
 * database, never from anything the buyer's browser said.
 */
const PartnerQuoteEnquiryDeposit = model
  .define("partner_quote_enquiry_deposit", {
    id: model.id({ prefix: "qdep" }).primaryKey(),
    enquiry: model.belongsTo(() => PartnerQuoteEnquiry, { mappedBy: "deposits" }),

    /** The shop's partner: the one supplier who gets the request once paid. */
    partner_id: model.text(),
    store_id: model.text(),
    sales_channel_id: model.text(),
    region_id: model.text(),
    amount: model.bigNumber(),
    currency_code: model.text(),
    /** The buyer's shop country, for the way back after paying. */
    country_code: model.text(),
    payment_collection_id: model.text(),
    /** sha256 of the buyer's token. The raw token is never stored. */
    token_hash: model.text(),

    status: model
      .enum([
        "awaiting_payment",
        "held",
        "credited",
        "refunding",
        "refunded",
        "refund_failed",
      ])
      .default("awaiting_payment"),
    payment_id: model.text().nullable(),
    paid_at: model.dateTime().nullable(),
    /** No quote by this time = the money goes back. */
    refund_due_at: model.dateTime().nullable(),

    credited_cart_id: model.text().nullable(),
    credited_quote_id: model.text().nullable(),

    refund_reason: model.text().nullable(),
    refund_error: model.text().nullable(),
    refund_attempts: model.number().default(0),
    /** The provider took our refund request; the money is not confirmed back yet. */
    refund_requested_at: model.dateTime().nullable(),
    /** Staff were told that it takes too long. */
    refund_warned_at: model.dateTime().nullable(),
    refunded_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["enquiry_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["payment_collection_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["token_hash"], unique: true, where: "deleted_at IS NULL" },
    { on: ["credited_cart_id"], where: "deleted_at IS NULL" },
    { on: ["status"], where: "deleted_at IS NULL" },
  ])

export default PartnerQuoteEnquiryDeposit
