import { model } from "@medusajs/framework/utils"

import PartnerQuoteBriefOption from "./partner-quote-brief-option"

/**
 * One kind of piece inside a style, when the order holds more than one: "20
 * plain stoles" and "3 extra pieces in one custom size". Steps and questions
 * point at it (`part_id`); each part has its own quantity, colours and total.
 *
 * A style with no part (every brief before this) works as it always has.
 */
const PartnerQuoteBriefPart = model.define("partner_quote_brief_part", {
  id: model.id({ prefix: "qbpart" }).primaryKey(),
  option: model.belongsTo(() => PartnerQuoteBriefOption, { mappedBy: "parts" }),

  title: model.text(),
  /** Set by staff. On a style with parts this replaces the buyer's "how many pieces?". */
  quantity: model.number(),
  /** The buyer may change the number of pieces, but not below this. Null = fixed. */
  min_quantity: model.number().nullable(),
  /** The number the buyer chose. Read it through `partQuantity`, never alone. */
  buyer_quantity: model.number().nullable(),
  /** In words, e.g. "70 × 200 cm". */
  size: model.text().nullable(),
  /** For the quote line. Staff only. */
  unit_weight_grams: model.number().nullable(),
  hs_code: model.text().nullable(),
  handmade_shawl: model.boolean().default(false),
  position: model.number().default(0),

  /** Off the buyer's page with its steps and questions, and out of every figure. Nothing is deleted. */
  hidden: model.boolean().default(false),
})

export default PartnerQuoteBriefPart
