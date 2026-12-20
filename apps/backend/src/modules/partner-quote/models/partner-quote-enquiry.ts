import { model } from "@medusajs/framework/utils"

import PartnerQuoteEnquirySupplier from "./partner-quote-enquiry-supplier"

/**
 * A producer's enquiry (#2856): "I need 5 Pashminas" — posted FOR a producer
 * partner (the buyer) by an admin, with the supplier partners invited to quote.
 *
 * Each invited supplier answers with an ordinary partner quote (their own store,
 * their own trade prices) carrying `enquiry_id`; the producer accepts one and
 * the existing `acceptQuoteWorkflow` builds the cart. Nothing here prices
 * anything — the quotes do.
 *
 * 🔴 Visibility is the whole risk: a supplier sees the enquiry and ITS OWN row
 * only, never the other suppliers or their quotes. See `lib/enquiry-view.ts`.
 */
const PartnerQuoteEnquiry = model
  .define("partner_quote_enquiry", {
    id: model.id({ prefix: "qenq" }).primaryKey(),

    /** The producer partner asking for the goods. */
    buyer_partner_id: model.text(),

    title: model.text(),
    details: model.text().nullable(),
    quantity: model.number().nullable(),
    /** ISO-2, lower case. */
    destination_country_code: model.text().nullable(),

    /**
     * Who the goods are really for, when the producer is buying for its own
     * customer (sila.you buying stoles for Richa). The QUOTE stays addressed to
     * the producer, who pays the supplier; this only tells the supplier whose
     * order it is and where it ships, so they can price the courier. The
     * customer never sees the supplier's price.
     */
    for_customer_name: model.text().nullable(),
    ship_to_city: model.text().nullable(),
    ship_to_postal_code: model.text().nullable(),

    status: model.enum(["open", "closed", "cancelled"]).default("open"),

    created_by_type: model.enum(["admin", "partner"]),
    created_by_id: model.text().nullable(),

    suppliers: model.hasMany(() => PartnerQuoteEnquirySupplier, {
      mappedBy: "enquiry",
    }),

    metadata: model.json().nullable(),
  })
  .cascades({ delete: ["suppliers"] })
  .indexes([
    { on: ["buyer_partner_id"], where: "deleted_at IS NULL" },
  ])

export default PartnerQuoteEnquiry
