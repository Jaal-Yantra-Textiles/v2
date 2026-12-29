import { model } from "@medusajs/framework/utils"

/** One row (`id: "default"`): JYT's monthly limits for Claude. */
const AiBudget = model.define("ai_budget", {
  id: model.id().primaryKey(),
  total_micros: model.number().default(100_000_000),
  partner_micros: model.number().default(45_000_000),
  /** Day the Claude credit renews: the subscription's billing day, not the 1st. */
  reset_day: model.number().default(1),
  last_notice: model.text().nullable(),
})

export default AiBudget
