import { defineLink } from "@medusajs/framework/utils";
import InventoryOrdersModule from "../modules/inventory_orders";
import InternalPaymentModule from "../modules/internal_payments";
import { linkOff, OFF_LINK } from "../lib/instance-modules"


/**
 * Links each inventory order line to a many payments item.
 * This enables loose coupling between order lines and inventory items across modules.
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("internal_payments", "inventory_orders") ? OFF_LINK : defineLink(
  InventoryOrdersModule.linkable.inventoryOrders,
  {
    linkable: InternalPaymentModule.linkable.internalPayments,
    isList: true, // Each order line links to many payment item
  }
);
