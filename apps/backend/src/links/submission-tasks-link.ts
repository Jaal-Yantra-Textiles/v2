import { defineLink } from "@medusajs/framework/utils"
import PaymentSubmissionsModule from "../modules/payment_submissions"
import TasksModule from "../modules/tasks"
import { linkOff, OFF_LINK } from "../lib/instance-modules"

// PaymentSubmission <-> Task (many:many)
// Enables partners to submit individual completed tasks for payment alongside
// (or independently of) designs.
// Skips itself on a store instance that leaves this module out (#3063).
export default linkOff("payment_submissions", "tasks") ? OFF_LINK : defineLink(
  {
    linkable: PaymentSubmissionsModule.linkable.paymentSubmission,
    isList: true,
  },
  {
    linkable: TasksModule.linkable.task,
    isList: true,
  }
)
