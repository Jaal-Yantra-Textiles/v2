import { model } from "@medusajs/framework/utils"

/**
 * The price a buyer would like to pay (#2984). FOR JYT ONLY.
 *
 * 🔴 The shop or maker must never learn the amount, the note, or that the
 * buyer asked at all. So this is a table of its own, with plain ids and NO
 * relation to the quote or the request: nothing that reads those, now or
 * later, can bring a row of it along. Read it only from admin routes and from
 * the buyer's own page (`src/lib/price-asks`), and never write any of it to a
 * quote event, a partner notification, an order or a log line.
 */
const PartnerQuotePriceAsk = model
  .define("partner_quote_price_ask", {
    id: model.id({ prefix: "qpask" }).primaryKey(),
    /** On a quote, or on a request nobody has quoted yet. */
    quote_id: model.text().nullable(),
    enquiry_id: model.text().nullable(),
    store_id: model.text(),
    /**
     * sha256 of the token given to the browser that asked. The quote link is
     * not enough to read an ask back: the shop has that link too.
     */
    token_hash: model.text().nullable(),

    amount: model.bigNumber(),
    basis: model.enum(["piece", "total"]),
    currency_code: model.text(),
    note: model.text().nullable(),

    /**
     * There was an earlier ask and this one did not carry its token. The quote
     * link can be forwarded, so it may not be from the same person.
     */
    is_unproven: model.boolean().default(false),

    status: model.enum(["open", "replaced", "revised", "declined"]).default("open"),
    /** What JYT answered the buyer. */
    reply_note: model.text().nullable(),
    revised_quote_id: model.text().nullable(),
    answered_at: model.dateTime().nullable(),
    answered_by: model.text().nullable(),

    /** The last time staff asked the shop, with JYT's own figure or none. */
    shop_asked_at: model.dateTime().nullable(),
    shop_asked_amount: model.bigNumber().nullable(),
    shop_asked_basis: model.text().nullable(),
  })
  .indexes([
    { on: ["quote_id"], where: "deleted_at IS NULL" },
    { on: ["enquiry_id"], where: "deleted_at IS NULL" },
    { on: ["status"], where: "deleted_at IS NULL" },
    { on: ["token_hash"], unique: true, where: "deleted_at IS NULL" },
  ])

export default PartnerQuotePriceAsk
