import { defineLink } from "@medusajs/framework/utils"
import InventoryOrdersModule from "../modules/inventory_orders"
import FullfilledOrdersModule from "../modules/fullfilled_orders"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Link inventory order lines to their fulfillment entries
// One order line can have many fulfillment entries; each fulfillment entry belongs to one order line.
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("fullfilled_orders", "inventory_orders") ? OFF_LINK : defineLink(
  { linkable: InventoryOrdersModule.linkable.inventoryOrderLine, isList: true },
  { linkable: FullfilledOrdersModule.linkable.lineFulfillment, isList: true }
)
