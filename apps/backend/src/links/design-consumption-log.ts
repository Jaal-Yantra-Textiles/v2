import { defineLink } from "@medusajs/framework/utils"
import DesignModule from "../modules/designs"
import ConsumptionLogModule from "../modules/consumption_log"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("consumption_log", "designs") ? OFF_LINK : defineLink(
  DesignModule.linkable.design,
  {
    linkable: ConsumptionLogModule.linkable.consumptionLog,
    isList: true,
  }
)
