import { defineLink } from "@medusajs/framework/utils"
import InventoryOrdersModule from "../modules/inventory_orders"
import FullfilledOrdersModule from "../modules/fullfilled_orders"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// An inventory order's carrier shipments (#772 follow-up). One order can ship
// in multiple consignments (partial completions, cancel-and-recreate), so both
// sides are lists — mirrors fullfilled-orders-orders.ts.
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("fullfilled_orders", "inventory_orders") ? OFF_LINK : defineLink(
  { linkable: InventoryOrdersModule.linkable.inventoryOrders, isList: true },
  { linkable: FullfilledOrdersModule.linkable.inventoryShipment, isList: true }
)
