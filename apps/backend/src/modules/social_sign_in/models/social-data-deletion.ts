import { model } from "@medusajs/framework/utils"

/**
 * A person asked Facebook to have their data deleted here. Kept so the status
 * page can answer; it holds no Facebook id, name or email.
 */
const SocialDataDeletion = model.define("social_data_deletion", {
  id: model.id({ prefix: "ssdel" }).primaryKey(),
  provider: model.text(),
  confirmation_code: model.text(),
  /** How many sign-in links were removed. 0: we held nothing. */
  removed: model.number().default(0),
}).indexes([{ on: ["confirmation_code"], unique: true, where: "deleted_at IS NULL" }])

export default SocialDataDeletion
