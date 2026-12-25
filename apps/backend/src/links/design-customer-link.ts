import { defineLink } from "@medusajs/framework/utils"
import DesignModule from "../modules/designs"
import CustomerModule from "@medusajs/medusa/customer"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("designs") ? OFF_LINK : defineLink(
  {
    linkable: DesignModule.linkable.design,
    isList: true,
  },
  {
    linkable: CustomerModule.linkable.customer,
    isList: true,
  }
)