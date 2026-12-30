import { model } from "@medusajs/framework/utils"

/**
 * Per-shop buying request settings (#2984). No row = the default: off.
 */
const PartnerQuoteStoreSetting = model
  .define("partner_quote_store_setting", {
    id: model.id({ prefix: "qsset" }).primaryKey(),
    store_id: model.text(),
    partner_id: model.text(),
    /** Set by JYT staff only. Without it the shop takes no requests, whatever its own switch says. */
    is_allowed: model.boolean().default(false),
    /** "Receive B2B buying requests" */
    receives_b2b_requests: model.boolean().default(false),
  })
  .indexes([{ on: ["store_id"], unique: true, where: "deleted_at IS NULL" }])

export default PartnerQuoteStoreSetting
