import { defineLink } from "@medusajs/framework/utils"
import ProductionRunsModule from "../modules/production_runs"
import TasksModule from "../modules/tasks"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("production_runs", "tasks") ? OFF_LINK : defineLink(
  { linkable: ProductionRunsModule.linkable.productionRuns, isList: true },
  { linkable: TasksModule.linkable.task, isList: true, field: "tasks" }
)
