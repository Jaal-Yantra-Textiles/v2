import { model } from "@medusajs/framework/utils"

import PartnerQuoteBrief from "./partner-quote-brief"

/**
 * A question the buyer answers on the brief (quantity, size, print spots…).
 * Questions are rows, not code, so each brief asks what that job needs.
 */
const PartnerQuoteBriefQuestion = model.define("partner_quote_brief_question", {
  id: model.id({ prefix: "qbq" }).primaryKey(),
  brief: model.belongsTo(() => PartnerQuoteBrief, { mappedBy: "questions" }),

  /** Stable key, e.g. "quantity". Unique within a brief. */
  key: model.text(),
  label: model.text(),
  help: model.text().nullable(),
  kind: model
    .enum(["text", "long_text", "number", "choice", "multi_choice", "colours", "date", "boolean", "link", "file"])
    .default("text"),
  /** choice / multi_choice: the allowed values. colours: presets, "Deep maroon #6b1f2a". */
  options: model.json().nullable(),
  /** choice / multi_choice: she may add a note to each pick, and an "Other" of her own. */
  allow_custom: model.boolean().default(false),
  required: model.boolean().default(false),
  /**
   * The styles (option ids) this question is for. Null = every style. A ready
   * made style asks only quantity, so its make-to-order questions name the
   * other styles (#2608). Hidden questions are never required.
   */
  option_ids: model.json().nullable(),
  /** Asked inside this part's card, on the part's own style. Null = about the whole order. */
  part_id: model.text().nullable(),
  /** colours: only the preset colours may be picked. */
  only_listed: model.boolean().default(false),
  /** colours in a part: the pieces must add up to the part's quantity before she can send. */
  must_add_up: model.boolean().default(false),
  position: model.number().default(0),

  /** The buyer's answer, already validated against `kind`. */
  answer: model.json().nullable(),
  answered_at: model.dateTime().nullable(),
})

export default PartnerQuoteBriefQuestion
