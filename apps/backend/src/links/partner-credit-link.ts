import { defineLink } from "@medusajs/framework/utils"
import PartnerModule from "../modules/partner"
import InternalPaymentModule from "../modules/internal_payments"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * Whose credit this is (#1712). A credit with no owner is unusable — the
 * partner ledger is reached BY partner, and `internal_payments` has no partner
 * column, which is exactly why payments needed `partner-payments-link`.
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("internal_payments") ? OFF_LINK : defineLink(
  PartnerModule.linkable.partner,
  {
    linkable: InternalPaymentModule.linkable.partnerCredit,
    isList: true,
    field: "credits",
  }
)
