import { defineLink } from "@medusajs/framework/utils"
import PartnerModule from "../modules/partner"
import InventoryOrderModule from "../modules/inventory_orders"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("inventory_orders") ? OFF_LINK : defineLink(
    PartnerModule.linkable.partner,
    {
        linkable: InventoryOrderModule.linkable.inventoryOrders,
        isList: true,
        field: 'inventory_orders'
    }
)
