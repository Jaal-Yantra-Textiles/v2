import { defineLink } from "@medusajs/framework/utils"
import InventoryOrdersModule from "../modules/inventory_orders"
import InternalPaymentModule from "../modules/internal_payments"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * The order a credit is earmarked against (#1712), when there is one.
 *
 * 🔑 OPTIONAL by design. devnathloom's 1,380 is earmarked for the still-open
 * partial order `01FAKE0012`, because that is where the founder decided it
 * should be consumed — but a credit can equally be partner-wide with no order
 * in mind, and forcing one would invent a decision nobody made.
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("internal_payments", "inventory_orders") ? OFF_LINK : defineLink(
  InventoryOrdersModule.linkable.inventoryOrders,
  {
    linkable: InternalPaymentModule.linkable.partnerCredit,
    isList: true,
    field: "credits",
  }
)
