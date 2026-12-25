import { defineLink } from "@medusajs/framework/utils";
import InventoryOrdersModule from "../modules/inventory_orders";
import InventoryModule from "@medusajs/medusa/inventory";
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("inventory_orders") ? OFF_LINK : defineLink(
  {
    linkable: InventoryOrdersModule.linkable.inventoryOrderLine,
    isList: true,
  },
  {
    linkable: InventoryModule.linkable.inventoryItem,
    isList: true,
  }
);