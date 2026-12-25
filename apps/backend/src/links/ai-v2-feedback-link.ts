import { defineLink } from "@medusajs/framework/utils"
import FeedbackModule from "../modules/feedback"
import AiVTwoModule from "../modules/aivtwo"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("aivtwo") ? OFF_LINK : defineLink(
  {
    linkable: AiVTwoModule.linkable.aiVtwoRun,
    isList: true,
    filterable: ["id", "run_id", "status", "thread_id", "resource_id"],
  },
  {
    linkable: FeedbackModule.linkable.feedback,
    isList: true,
    filterable: ["id", "rating", "status", "submitted_at"],
  }
)
