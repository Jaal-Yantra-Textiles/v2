import { model } from "@medusajs/framework/utils"

/**
 * What the producer decided after checking a sample: go on with the full
 * order, or stop. Kept on the LAST stage's request; one per round, so two
 * presses cannot both decide.
 */
const DesignSampleDecision = model
  .define("design_sample_decision", {
    id: model.id({ prefix: "dsdec" }).primaryKey(),
    inquiry_id: model.text(),
    round: model.number().default(1),
    decision: model.enum(["approve", "stop"]),
    notes: model.text().nullable(),
    decided_by_partner_id: model.text(),
  })
  .indexes([
    { on: ["inquiry_id", "round"], name: "uniq_design_sample_decision_round", unique: true, where: "deleted_at IS NULL" },
  ])

export default DesignSampleDecision
