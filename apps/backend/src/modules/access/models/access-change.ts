import { model } from "@medusajs/framework/utils"

/**
 * Who changed which role or assignment, and when. Written in the same
 * transaction as the change itself, and never edited or deleted.
 */
const AccessChange = model
  .define("access_change", {
    id: model.id({ prefix: "accchg" }).primaryKey(),
    /** user | api_key | system */
    actor_type: model.text(),
    actor_id: model.text(),
    /** role_created | role_updated | role_deleted | assignment_set | trial_set */
    action: model.text(),
    /** For a role change: the role. For an assignment: the role given. */
    role_id: model.text().nullable(),
    subject_type: model.text().nullable(),
    subject_id: model.text().nullable(),
    role_before: model.text().nullable(),
    role_after: model.text().nullable(),
    trial_before: model.text().nullable(),
    trial_after: model.text().nullable(),
    /** A role's name and grid before and after an edit. */
    detail: model.json().nullable(),
  })
  .indexes([
    { on: ["subject_type", "subject_id"], where: "deleted_at IS NULL" },
    { on: ["role_id"], where: "deleted_at IS NULL" },
  ])

export default AccessChange
