import { defineLink } from "@medusajs/framework/utils"
import DesignModule from "../modules/designs"
import WorkOrderModule from "../modules/work_orders"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// #2262 S0 — READ-ONLY: a work-order line → the design it produces.
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("designs", "work_orders") ? OFF_LINK : defineLink(
  { linkable: WorkOrderModule.linkable.workOrderItem, field: "design_id" },
  DesignModule.linkable.design,
  { readOnly: true }
)
