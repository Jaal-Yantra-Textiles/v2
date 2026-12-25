import { defineLink } from "@medusajs/framework/utils"
import PaymentSubmissionsModule from "../modules/payment_submissions"
import DesignModule from "../modules/designs"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// PaymentSubmission <-> Design (many:many)
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("designs", "payment_submissions") ? OFF_LINK : defineLink(
  {
    linkable: PaymentSubmissionsModule.linkable.paymentSubmission,
    isList: true,
  },
  {
    linkable: DesignModule.linkable.design,
    isList: true,
  }
)
