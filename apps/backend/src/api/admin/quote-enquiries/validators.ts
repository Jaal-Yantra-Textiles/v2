import { z } from "@medusajs/framework/zod"

/**
 * Producer enquiries (#2856). `zodValidator` forces `.strict()`, so every field
 * the UIs may send must be named here.
 */
const countryCode = z
  .string()
  .trim()
  .length(2, "Use a two-letter country code")
  .transform((s) => s.toLowerCase())

export const EnquiryFieldsShape = z.object({
  title: z.string().trim().min(1).max(200),
  details: z.string().max(5000).nullish(),
  quantity: z.number().int().positive().nullish(),
  destination_country_code: countryCode.nullish(),
  /** The producer's own customer the goods are for (shown to suppliers). */
  for_customer_name: z.string().trim().max(200).nullish(),
  /**
   * Set = the supplier's quote is addressed to this customer, who buys from
   * the supplier directly. Blank/null = it goes to the producer, as before.
   * "" is accepted and stored as null, so a form can clear it.
   */
  for_customer_email: z
    .union([z.literal(""), z.string().trim().toLowerCase().email().max(320)])
    .nullish(),
  for_customer_phone: z.string().trim().max(40).nullish(),
  ship_to_address_1: z.string().trim().max(300).nullish(),
  ship_to_city: z.string().trim().max(120).nullish(),
  ship_to_postal_code: z.string().trim().max(20).nullish(),
})

export const AdminCreateQuoteEnquiryReq = EnquiryFieldsShape.extend({
  buyer_partner_id: z.string().min(1),
  supplier_partner_ids: z.array(z.string().min(1)).min(1, "Invite at least one supplier"),
})
export type AdminCreateQuoteEnquiryReqType = z.infer<typeof AdminCreateQuoteEnquiryReq>

export const AdminUpdateQuoteEnquiryReq = EnquiryFieldsShape.partial().extend({
  status: z.enum(["open", "closed", "cancelled"]).optional(),
  supplier_partner_ids: z.array(z.string().min(1)).min(1, "Invite at least one supplier").optional(),
})
export type AdminUpdateQuoteEnquiryReqType = z.infer<typeof AdminUpdateQuoteEnquiryReq>

export const AdminEnquiryPaymentLinkReq = z.object({
  quote_id: z.string().min(1).nullish(),
  preview: z.boolean().optional(),
  confirm: z.boolean().optional(),
})
export type AdminEnquiryPaymentLinkReqType = z.infer<typeof AdminEnquiryPaymentLinkReq>
