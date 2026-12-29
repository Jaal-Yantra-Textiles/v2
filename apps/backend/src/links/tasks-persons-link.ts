
import { defineLink } from "@medusajs/framework/utils"
import TasksModule from "../modules/tasks"
import PersonModule from "../modules/person"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

/**
 * In this case we define links for the task to persons, 
 * where we want to be able to retrieve a single persons linked to a task
 */

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("tasks") ? OFF_LINK : defineLink(
    TasksModule.linkable.task,
  {
    linkable: PersonModule.linkable.person
  },
  
)