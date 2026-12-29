import { defineLink } from "@medusajs/framework/utils"
import InventoryOrdersModule from "../modules/inventory_orders"
import WorkOrderModule from "../modules/work_orders"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// #2262 S0 — READ-ONLY: `work_order.inventory_order_id` → the inventory order an
// inventory work order IS. 1:1, so an id column, not a pivot table.
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("inventory_orders", "work_orders") ? OFF_LINK : defineLink(
  { linkable: WorkOrderModule.linkable.workOrder, field: "inventory_order_id" },
  InventoryOrdersModule.linkable.inventoryOrders,
  { readOnly: true }
)
