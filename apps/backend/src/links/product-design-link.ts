

import { defineLink } from "@medusajs/framework/utils"
import ProductModule  from "@medusajs/medusa/product"
import DesignModule from "../modules/designs"
import { linkOff, OFF_LINK } from "../lib/instance-modules"
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("designs") ? OFF_LINK : defineLink(
  { linkable: ProductModule.linkable.product, isList: true },
  { linkable: DesignModule.linkable.design, isList: true }
)