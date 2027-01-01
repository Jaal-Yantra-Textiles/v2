import { model } from "@medusajs/framework/utils"

/**
 * A role somebody made. The ready-made roles, Full access included,
 * are NOT rows: they live in `src/lib/access/ready-made-roles.ts` with fixed
 * ids, so a change to one ships with the code and cannot be edited away here.
 */
const AccessRole = model
  .define("access_role", {
    id: model.id({ prefix: "accrole" }).primaryKey(),
    /** staff | partner. Partner roles arrive in a later phase. */
    side: model.text().default("staff"),
    /** The partner whose owner made this role. Null for a staff role. */
    owner_partner_id: model.text().nullable(),
    name: model.text().searchable(),
    description: model.text().nullable(),
    created_by: model.text().nullable(),
  })
  .indexes([{ on: ["side", "owner_partner_id"], where: "deleted_at IS NULL" }])

export default AccessRole
