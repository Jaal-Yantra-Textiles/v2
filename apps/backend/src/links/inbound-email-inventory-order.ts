import { defineLink } from "@medusajs/framework/utils"
import InboundEmailModule from "../modules/inbound_emails"
import InventoryOrdersModule from "../modules/inventory_orders"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("inbound_emails", "inventory_orders") ? OFF_LINK : defineLink(
  {
    linkable: InboundEmailModule.linkable.inboundEmail,
    isList: true,
  },
  {
    linkable: InventoryOrdersModule.linkable.inventoryOrders,
    isList: true,
  }
)
