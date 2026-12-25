import { defineLink } from "@medusajs/framework/utils"
import InventoryModule from "@medusajs/medusa/inventory"
import ConsumptionLogModule from "../modules/consumption_log"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("consumption_log") ? OFF_LINK : defineLink(
  InventoryModule.linkable.inventoryItem,
  {
    linkable: ConsumptionLogModule.linkable.consumptionLog,
    isList: true,
  }
)
