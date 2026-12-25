import { defineLink } from "@medusajs/framework/utils";
import InventoryOrdersModule from "../modules/inventory_orders";
import TasksModule from "../modules/tasks";
import { linkOff, OFF_LINK } from "../lib/instance-modules"


/**
 * Links each inventory order line to multiple tasks.
 * This enables loose coupling between order lines and inventory items and tasks across modules.
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("inventory_orders", "tasks") ? OFF_LINK : defineLink(
  { linkable: InventoryOrdersModule.linkable.inventoryOrders, isList: true },
  { linkable: TasksModule.linkable.task, isList: true , field: 'tasks' }
)
