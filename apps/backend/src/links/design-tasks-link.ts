

import { defineLink } from "@medusajs/framework/utils"
import DesignModule from "../modules/designs"
import TasksModule from "../modules/tasks"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * We link the designs to the tasks, 
 * each design can have multiple tasks linked 
 */
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("designs", "tasks") ? OFF_LINK : defineLink(
    DesignModule.linkable.design,
    {
      linkable: TasksModule.linkable.task,
      isList: true,
    },
    {
      database: {
        extraColumns: {
          phase: { type: "text", nullable: true },
          transaction_id: { type: "text", nullable: true },
          priority: { type: "text", nullable: true },
          metadata: { type: "json", nullable: true },
        },
      },
    }
)