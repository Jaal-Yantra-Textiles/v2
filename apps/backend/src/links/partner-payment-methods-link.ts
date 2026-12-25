import { defineLink } from "@medusajs/framework/utils"
import PartnerModule from "../modules/partner"
import InternalPaymentModule from "../modules/internal_payments"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("internal_payments") ? OFF_LINK : defineLink(
  { linkable: PartnerModule.linkable.partner, isList: true, field: "payment_methods" },
  { linkable: InternalPaymentModule.linkable.internalPaymentDetails, isList: true, field: "partners" }
)
