import InternalPaymentModule from "../modules/internal_payments"
import PersonModule from "../modules/person"
import { defineLink } from "@medusajs/framework/utils"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("internal_payments") ? OFF_LINK : defineLink(
  { linkable: PersonModule.linkable.person, isList: true },
  { linkable: InternalPaymentModule.linkable.internalPayments, isList: true, field: 'payments' }
)