import { defineLink } from "@medusajs/framework/utils"
import InventoryOrderModule from "../modules/inventory_orders"
import FeedbackModule from "../modules/feedback"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("inventory_orders") ? OFF_LINK : defineLink(
    { linkable: InventoryOrderModule.linkable.inventoryOrders, isList: true, filterable: ["id", "status", "order_number"] },
    { linkable: FeedbackModule.linkable.feedback, isList: true, filterable: ["id", "rating", "status", "submitted_at"] }
)
