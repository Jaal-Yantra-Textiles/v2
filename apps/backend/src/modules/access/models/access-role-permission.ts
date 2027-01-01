import { model } from "@medusajs/framework/utils"

/** One area of one custom role, and how far the role reaches in it. */
const AccessRolePermission = model
  .define("access_role_permission", {
    id: model.id({ prefix: "accperm" }).primaryKey(),
    role_id: model.text(),
    /** An area id from `src/lib/access/areas.ts`. */
    area: model.text(),
    /** none | view | manage | approve. */
    level: model.text().default("none"),
  })
  .indexes([{ on: ["role_id", "area"], unique: true, where: "deleted_at IS NULL" }])

export default AccessRolePermission
