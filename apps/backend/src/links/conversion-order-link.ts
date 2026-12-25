import { defineLink } from "@medusajs/framework/utils"
import { Modules } from "@medusajs/framework/utils"
import AdPlanningModule from "../modules/ad-planning"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * Read-only link from Conversion to Order
 *
 * Enables graph queries like:
 * - Get conversion with order details
 * - Get order with its conversion attribution
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("ad-planning") ? OFF_LINK : defineLink(
  {
    linkable: {
      serviceName: Modules.ORDER,
      primaryKey: "id",
      field: "order",
    },
    field: "id",
    isList: true,
  },
  {
    ...AdPlanningModule.linkable.conversion.id,
    primaryKey: "order_id",
  },
  {
    readOnly: true,
  }
)
