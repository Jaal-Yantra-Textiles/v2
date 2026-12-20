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
     * customer (sila.you buying stoles for Richa), and where they ship.
     *
     * 🔑 `for_customer_email` decides who the supplier's quote is ADDRESSED to:
     * - set: the quote goes to the customer, who accepts and pays the supplier
     *   directly through the ordinary quote link; the producer earns through
     *   the supplier's payout fee rules and cannot accept it as themselves.
     * - null: the quote goes to the producer, who pays the supplier (the
     *   original #2856 flow); the customer details are context only.
     */
    for_customer_name: model.text().nullable(),
    for_customer_email: model.text().nullable(),
    for_customer_phone: model.text().nullable(),
    ship_to_address_1: model.text().nullable(),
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
