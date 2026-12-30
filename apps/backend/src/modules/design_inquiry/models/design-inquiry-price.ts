import { model } from "@medusajs/framework/utils"

/**
 * A maker's second price on a SAMPLE request: what the full order will cost
 * once the sample is approved. The sample's own price stays on the response
 * (that is what accept and the bill read); this row never bills anything.
 *
 * One row per answer. The maker changing their price replaces it, and it
 * freezes with the answer when the producer accepts the sample.
 */
const DesignInquiryPrice = model
  .define("design_inquiry_price", {
    id: model.id({ prefix: "dinqp" }).primaryKey(),
    response_id: model.text(),
    quantity: model.number(),
    unit: model.text().default("piece"),
    unit_price: model.bigNumber(),
    setup_fee: model.bigNumber().default(0),
    /** unit_price x quantity + setup_fee, worked out here, never sent in. */
    total: model.bigNumber(),
    currency_code: model.text().default("inr"),
    lead_time_days: model.number().nullable(),
    firm_until: model.dateTime().nullable(),
    /** The maker's own saved rate that filled the form in, when one covers this quantity. */
    rate_id: model.text().nullable(),
  })
  .indexes([{ on: ["response_id"], name: "uniq_design_inquiry_price_response", unique: true, where: "deleted_at IS NULL" }])

export default DesignInquiryPrice
