import { defineLink } from "@medusajs/framework/utils"
import InventoryOrdersModule from "../modules/inventory_orders"
import FullfilledOrdersModule from "../modules/fullfilled_orders"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Optional convenience link: inventory orders to their fulfillment entries
// One order can have many fulfillment entries (across its lines)
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("fullfilled_orders", "inventory_orders") ? OFF_LINK : defineLink(
  { linkable: InventoryOrdersModule.linkable.inventoryOrders, isList: true },
  { linkable: FullfilledOrdersModule.linkable.lineFulfillment, isList: true }
)
