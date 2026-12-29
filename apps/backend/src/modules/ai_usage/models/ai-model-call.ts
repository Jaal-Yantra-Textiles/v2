import { model } from "@medusajs/framework/utils"

/**
 * One row per paid assistant turn: what it cost and who paid.
 *
 * Kept apart from `ai_usage_event`, which counts events and says itself it is
 * not billing-grade. A row is written `reserved` BEFORE the call, holding the
 * most the turn can cost, and settled to the real cost after it. So two turns
 * at the limit cannot both slip through, and a crashed turn stays counted.
 *
 * Money is whole micro-dollars (1 USD = 1,000,000): no float sums.
 */
const AiModelCall = model.define("ai_model_call", {
  id: model.id({ prefix: "aicall" }).primaryKey(),
  partner_id: model.text(),
  /** jyt = JYT's credit (limited) · partner = the partner's own key (not). */
  paid_by: model.enum(["jyt", "partner"]),
  platform_id: model.text().nullable(),
  model: model.text(),
  feature: model.text(),
  status: model.enum(["reserved", "done", "failed"]).default("reserved"),
  /** What went wrong, as a code. Never the provider's own message. */
  error_code: model.text().nullable(),
  /** Counted against the limits: the reserve first, then the real cost. */
  cost_micros: model.number().default(0),
  requests: model.number().default(0),
  input_tokens: model.number().default(0),
  cache_write_tokens: model.number().default(0),
  cache_read_tokens: model.number().default(0),
  output_tokens: model.number().default(0),
}).indexes([
  { on: ["paid_by", "created_at"], where: "deleted_at IS NULL" },
  { on: ["partner_id", "created_at"], where: "deleted_at IS NULL" },
] as any)

export default AiModelCall
