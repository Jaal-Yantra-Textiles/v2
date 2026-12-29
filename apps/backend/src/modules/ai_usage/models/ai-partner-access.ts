import { model } from "@medusajs/framework/utils"

/**
 * Which partners may use the Claude JYT pays for. Staff only: no partner route
 * writes here. No row, or `enabled: false`, means today's assistant.
 */
const AiPartnerAccess = model.define("ai_partner_access", {
  id: model.id({ prefix: "aiacc" }).primaryKey(),
  partner_id: model.text(),
  enabled: model.boolean().default(false),
  /** Null = the standard limit per partner from `ai_budget`. */
  limit_micros: model.number().nullable(),
  /** `<period start>:<80|100>` of the last notice sent to staff. */
  last_notice: model.text().nullable(),
}).indexes([{ on: ["partner_id"], unique: true, where: "deleted_at IS NULL" }])

export default AiPartnerAccess
