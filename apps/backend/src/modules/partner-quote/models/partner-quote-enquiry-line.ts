import { model } from "@medusajs/framework/utils"

import PartnerQuoteEnquiry from "./partner-quote-enquiry"

/**
 * One piece on a buying request (#2984): what the buyer picked and how many.
 *
 * Titles, options and the picture are COPIED when the request is made, so it
 * still reads right after the shop renames or removes the product. The ids are
 * nullable on purpose: a request made from a quote brief has styles that are
 * not products yet, and it fills this same table.
 */
const PartnerQuoteEnquiryLine = model
  .define("partner_quote_enquiry_line", {
    id: model.id({ prefix: "qenql" }).primaryKey(),
    enquiry: model.belongsTo(() => PartnerQuoteEnquiry, { mappedBy: "lines" }),

    product_id: model.text().nullable(),
    variant_id: model.text().nullable(),
    title: model.text(),
    variant_title: model.text().nullable(),
    /** [{ label: "Size", value: "Large" }] */
    options: model.json().nullable(),
    thumbnail: model.text().nullable(),
    quantity: model.number(),
    note: model.text().nullable(),
    position: model.number().default(0),
  })
  .indexes([{ on: ["enquiry_id"], where: "deleted_at IS NULL" }])

export default PartnerQuoteEnquiryLine
