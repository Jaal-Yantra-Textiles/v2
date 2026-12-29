import { defineLink } from "@medusajs/framework/utils"
import PartnerModule from "../modules/partner"
import InternalPaymentModule from "../modules/internal_payments"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Partner -> InternalPayments (many payments per partner)
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("internal_payments") ? OFF_LINK : defineLink(
  PartnerModule.linkable.partner,
  {
    linkable: InternalPaymentModule.linkable.internalPayments,
    isList: true,
    field: "payments",
  }
)
