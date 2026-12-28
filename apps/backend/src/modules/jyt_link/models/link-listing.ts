import { model } from "@medusajs/framework/utils"

/**
 * #3090 — a product a DEDICATED store chose to share with JYT.
 *
 * The store pushes its shared products over the signed JYT link (the seller
 * grants this on their own store). JYT shows them on its own pages and sends
 * buyers to `url` on the store; the store reports the sale back when it is
 * paid. A store that withdraws, or stops pushing, drops off JYT's pages:
 * no sharing means no referrals.
 *
 * Never a JYT product: it cannot be bought on JYT. Price and stock are the
 * store's, as last pushed.
 */
const LinkListing = model
  .define("link_listing", {
    id: model.id({ prefix: "llst" }).primaryKey(),
    partner_id: model.text().index(),
    /** The product's id on the store. */
    product_ref: model.text(),
    handle: model.text(),
    title: model.text(),
    subtitle: model.text().nullable(),
    description: model.text().nullable(),
    thumbnail: model.text().nullable(),
    /** Image URLs, as the store serves them. */
    images: model.json().nullable(),
    /** The product page on the store. */
    url: model.text(),
    /** Lowest price per currency: [{ currency_code, amount }] (major units). */
    prices: model.json().nullable(),
    /** Last time the store pushed this product. Stale listings are hidden. */
    synced_at: model.dateTime(),
    metadata: model.json().nullable(),
  })
  .indexes([{ on: ["partner_id", "product_ref"], unique: true }])

export default LinkListing
