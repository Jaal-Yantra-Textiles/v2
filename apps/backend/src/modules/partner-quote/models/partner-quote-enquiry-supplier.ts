import { model } from "@medusajs/framework/utils"

import PartnerQuoteEnquiry from "./partner-quote-enquiry"

/**
 * One supplier invited to quote on an enquiry (#2856).
 *
 * `quote_id` points at the supplier's latest quote for this enquiry. A row is
 * only ever REMOVED while it is still `invited` with no quote — a quoted or
 * declined row is history and stays (see `planSupplierSet`).
 */
const PartnerQuoteEnquirySupplier = model
  .define("partner_quote_enquiry_supplier", {
    id: model.id({ prefix: "qenqs" }).primaryKey(),
    enquiry: model.belongsTo(() => PartnerQuoteEnquiry, { mappedBy: "suppliers" }),

    supplier_partner_id: model.text(),
    status: model.enum(["invited", "quoted", "declined"]).default("invited"),
    quote_id: model.text().nullable(),
  })
  .indexes([
    {
      on: ["enquiry_id", "supplier_partner_id"],
      unique: true,
      where: "deleted_at IS NULL",
    },
    { on: ["supplier_partner_id"], where: "deleted_at IS NULL" },
  ])

export default PartnerQuoteEnquirySupplier
