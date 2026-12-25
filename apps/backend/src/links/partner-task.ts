import { defineLink } from "@medusajs/framework/utils"
import PartnerModule from "../modules/partner"
import TaskModule from "../modules/tasks"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("tasks") ? OFF_LINK : defineLink(
    { linkable: PartnerModule.linkable.partner, isList: true, filterable: ["id", "name", "handle", "status"] },
    { linkable: TaskModule.linkable.task, isList: true , filterable: ["id", "title", "status", "priority"]}
)
