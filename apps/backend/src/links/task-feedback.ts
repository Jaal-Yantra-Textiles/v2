import { defineLink } from "@medusajs/framework/utils"
import TaskModule from "../modules/tasks"
import FeedbackModule from "../modules/feedback"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("tasks") ? OFF_LINK : defineLink(
    { linkable: TaskModule.linkable.task, isList: true, filterable: ["id", "title", "status", "priority"] },
    { linkable: FeedbackModule.linkable.feedback, isList: true, filterable: ["id", "rating", "status", "submitted_at"] }
)
