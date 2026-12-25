import { defineLink } from "@medusajs/framework/utils";
import InventoryOrdersModule from "../modules/inventory_orders";
import StockLocationModule from "@medusajs/medusa/stock-location";
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("inventory_orders") ? OFF_LINK : defineLink(
  { linkable: InventoryOrdersModule.linkable.inventoryOrders, isList: true },
  { linkable: StockLocationModule.linkable.stockLocation, isList: true }, {
    database: { 
      extraColumns: {
        from_location: { type: 'boolean', nullable: true },
        to_location: { type: 'boolean', nullable: true } 
      } 
    }
  }
);