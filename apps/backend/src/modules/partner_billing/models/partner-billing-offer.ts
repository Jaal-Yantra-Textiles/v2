import { model } from "@medusajs/framework/utils"

/**
 * A billing offer granted to a partner (#2732): "2 months free once you
 * pass 10 production runs", a goodwill discount, a launch deal.
 *
 * Granted by staff or by a visual flow (workflow `grant-partner-billing-offer`
 * via the flow's "trigger workflow" step). Monthly bills consume active
 * offers when they are generated:
 *
 * - `free_plan_months`: the plan fee is waived; `remaining` counts months
 *   left (a yearly renewal consumes 12, or as many as remain, pro rata).
 * - `fees_percent_off`: `value` % off the commission line, `remaining`
 *   bills left (null = until expiry).
 * - `fixed_off`: `value` (in the bill currency) off the bill, once.
 *
 * Never deleted: `status` moves active → used / cancelled, so a bill can
 * always show which offer it consumed.
 */
const PartnerBillingOffer = model.define("partner_billing_offer", {
  id: model.id({ prefix: "ptboff" }).primaryKey(),
  partner_id: model.text(),
  kind: model.enum(["free_plan_months", "fees_percent_off", "fixed_off"]),
  value: model.number(),
  remaining: model.number().nullable(),
  status: model.enum(["active", "used", "cancelled"]).default("active"),
  reason: model.text(),
  source: model.text().default("admin"),
  expires_at: model.dateTime().nullable(),
  metadata: model.json().nullable(),
}).indexes([{ on: ["partner_id"] }])

export default PartnerBillingOffer
