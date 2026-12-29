import { model } from "@medusajs/framework/utils"

/**
 * "This product is a handmade shawl": GST 5% at any price (CBIC Notification
 * 13/2025-CT(Rate), handmade / hand-embroidered shawls, HSN 6117 and 6214).
 *
 * One row per product. Two separate answers, on purpose:
 *  - `is_confirmed` is JYT staff's, and the only one the GST rate reads
 *    (`modules/in-gst-tax/lib/handmade.ts`).
 *  - `partner_says` is the partner's word, shown to staff to help them decide.
 *    It never changes a rate.
 *
 * Not product metadata: a partner can write their product's metadata.
 */
const HandmadeShawlMark = model
  .define("handmade_shawl_mark", {
    id: model.id({ prefix: "hsmk" }).primaryKey(),
    product_id: model.text(),

    is_confirmed: model.boolean().default(false),
    /** The staff user who last set or removed the mark, and why. */
    confirmed_by: model.text().nullable(),
    confirmed_at: model.dateTime().nullable(),
    note: model.text().nullable(),

    partner_says: model.boolean().nullable(),
    partner_id: model.text().nullable(),
    partner_said_at: model.dateTime().nullable(),
  })
  .indexes([{ on: ["product_id"], unique: true, where: "deleted_at IS NULL" }])

export default HandmadeShawlMark
