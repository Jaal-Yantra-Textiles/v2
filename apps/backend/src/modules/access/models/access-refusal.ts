import { model } from "@medusajs/framework/utils"

/**
 * What a role would have refused (watch mode) or did refuse. One row per
 * person, route and day, with a count, so a busy page cannot flood the table.
 */
const AccessRefusal = model
  .define("access_refusal", {
    id: model.id({ prefix: "accref" }).primaryKey(),
    subject_type: model.text(),
    subject_id: model.text(),
    /** The role that was judged (the trial role during a watch period). */
    role_id: model.text().nullable(),
    method: model.text(),
    /** The path with ids replaced by `:id`. */
    route: model.text(),
    area: model.text(),
    level_needed: model.text(),
    /** YYYY-MM-DD (UTC). */
    day: model.text(),
    count: model.number().default(1),
    /** True when the request really was refused, false when only recorded. */
    blocked: model.boolean().default(false),
    last_at: model.dateTime().nullable(),
  })
  .indexes([
    { on: ["subject_type", "subject_id", "method", "route", "day", "blocked"], unique: true, where: "deleted_at IS NULL" },
    { on: ["day"], where: "deleted_at IS NULL" },
  ])

export default AccessRefusal
