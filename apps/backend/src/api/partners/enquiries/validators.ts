import { z } from "@medusajs/framework/zod"

import { EnquiryFieldsShape } from "../../admin/quote-enquiries/validators"
import { QuoteExtraPicksInput } from "../../../modules/partner-quote/lib/quote-extras"

/** The producer edits their own enquiry's wording — nothing else (#2856). */
export const PartnerUpdateEnquiryReq = EnquiryFieldsShape.partial()
export type PartnerUpdateEnquiryReqType = z.infer<typeof PartnerUpdateEnquiryReq>

/**
 * Accepting a supplier's quote. Street-level address only — the quote already
 * fixed the country it was priced for, and the workflow merges this over it.
 */
export const PartnerAcceptEnquiryQuoteReq = z.object({
  shipping_address: z
    .object({
      first_name: z.string().nullish(),
      last_name: z.string().nullish(),
      company: z.string().nullish(),
      address_1: z.string().nullish(),
      address_2: z.string().nullish(),
      city: z.string().nullish(),
      postal_code: z.string().nullish(),
      province: z.string().nullish(),
      phone: z.string().nullish(),
    })
    .nullish(),
  /** Extras the producer picked from the quote's offered list (`qx_1`…). */
  extras: QuoteExtraPicksInput.nullish(),
})
export type PartnerAcceptEnquiryQuoteReqType = z.infer<typeof PartnerAcceptEnquiryQuoteReq>
