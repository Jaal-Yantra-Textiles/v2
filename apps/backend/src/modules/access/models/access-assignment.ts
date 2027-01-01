import { model } from "@medusajs/framework/utils"

/**
 * The role one person (or key) holds. One row per subject.
 *
 * `role_id` is the role that counts. `trial_role_id` is the role being tried
 * out during a watch period: it blocks nothing, the guard only records what it
 * WOULD have refused.
 */
const AccessAssignment = model
  .define("access_assignment", {
    id: model.id({ prefix: "accasg" }).primaryKey(),
    /** user | api_key | partner_admin (later phase). */
    subject_type: model.text(),
    subject_id: model.text(),
    /** A ready-made role id or an `access_role` id. Null = no role. */
    role_id: model.text().nullable(),
    trial_role_id: model.text().nullable(),
    /** Optional narrowing, e.g. scope_type "partner" + a partner id. Null = everything. */
    scope_type: model.text().nullable(),
    scope_id: model.text().nullable(),
    assigned_by: model.text().nullable(),
  })
  .indexes([
    { on: ["subject_type", "subject_id"], unique: true, where: "deleted_at IS NULL" },
    { on: ["role_id"], where: "deleted_at IS NULL" },
  ])

export default AccessAssignment
