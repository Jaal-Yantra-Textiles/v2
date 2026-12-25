import { defineLink } from "@medusajs/framework/utils"
import ProductionRunsModule from "../modules/production_runs"
import ConsumptionLogModule from "../modules/consumption_log"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("consumption_log", "production_runs") ? OFF_LINK : defineLink(
  { linkable: ProductionRunsModule.linkable.productionRuns, isList: true },
  {
    linkable: ConsumptionLogModule.linkable.consumptionLog,
    isList: true,
    field: "consumption_logs",
  }
)
