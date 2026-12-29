import { defineLink } from "@medusajs/framework/utils"
import PartnerModule from "../modules/partner"
import PaymentSubmissionsModule from "../modules/payment_submissions"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Partner -> PaymentSubmissions (many submissions per partner)
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("payment_submissions") ? OFF_LINK : defineLink(
  PartnerModule.linkable.partner,
  {
    linkable: PaymentSubmissionsModule.linkable.paymentSubmission,
    isList: true,
    field: "payment_submissions",
  }
)
