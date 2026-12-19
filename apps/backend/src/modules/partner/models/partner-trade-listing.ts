import { model } from "@medusajs/framework/utils"

/**
 * #2935 — a partner's choice to let OTHER partners buy one of their products
 * (as a material for their own production), set per product by the owner.
 *
 * Off unless a row says `enabled = true`: a partner's finished products are
 * theirs to sell in their shop, and only what they open up shows in other
 * partners' supplier catalog and can be put on a purchase. Raw materials and
 * stock rows with no product behind them need no switch.
 *
 * Plain ids, not links: product lives in another module and the pair is the
 * whole record. One row per (partner, product); turning it off keeps the row
 * (enabled = false) so "who opened this, and when" survives.
 */
const PartnerTradeListing = model
  .define("partner_trade_listing", {
    id: model.id({ prefix: "ptl" }).primaryKey(),
    partner_id: model.text(),
    product_id: model.text(),
    enabled: model.boolean().default(false),
  })
  .indexes([
    {
      on: ["partner_id", "product_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
    { on: ["product_id"], where: "deleted_at IS NULL" },
  ])

export default PartnerTradeListing
