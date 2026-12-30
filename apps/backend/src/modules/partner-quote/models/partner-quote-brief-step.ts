import { model } from "@medusajs/framework/utils"

import PartnerQuoteBriefChoice from "./partner-quote-brief-choice"
import PartnerQuoteBriefOption from "./partner-quote-brief-option"

/**
 * One step of an option: the fabric, a print, the stitching.
 *
 * A step with NO choices is shown as "we're exploring partners for this"
 * (decided 2026-11-25): offered, not hidden, and never priced.
 */
const PartnerQuoteBriefStep = model.define("partner_quote_brief_step", {
  id: model.id({ prefix: "qbstep" }).primaryKey(),
  option: model.belongsTo(() => PartnerQuoteBriefOption, { mappedBy: "steps" }),

  /** The part of the style this step is for. Null = the whole order (a per-piece step then counts for every piece). */
  part_id: model.text().nullable(),

  position: model.number().default(0),
  label: model.text(),
  /** `fabric` is material bought by length; `process` is work done to it. */
  kind: model.enum(["fabric", "process"]).default("process"),
  /** A slug from partner_capability/lib/techniques.ts, when there is one. */
  technique: model.text().nullable(),

  /**
   * How much of the rate's unit ONE piece uses (0.8 metre of fabric per bag).
   * Null = one rate unit per piece. Only used for the estimate.
   */
  qty_per_piece: model.float().nullable(),

  note: model.text().nullable(),

  /**
   * Our estimate of this step's days for the order, used when the partner's
   * rate has no `lead_days` (most prod rates don't yet). Null = unknown.
   */
  lead_days: model.number().nullable(),

  /** The buyer's pick when more than one partner can do the step. */
  selected_choice_id: model.text().nullable(),

  /**
   * An extra the buyer may add (her own colour, a certificate). An optional
   * step counts in the estimate and timeline ONLY when `buyer_included`;
   * a required step always counts.
   */
  optional: model.boolean().default(false),
  /** The buyer turned this optional step on. Ignored for required steps. */
  buyer_included: model.boolean().default(false),
  /**
   * The step's figure is charged ONCE for the order, not per piece: ₹500 "per
   * colour" is one dye lot for all her stoles. `qty_per_piece` then counts
   * the units for the order (colours). Default per piece.
   */
  per_order: model.boolean().default(false),
  /**
   * Taken off the brief: the buyer never sees it and it counts nowhere. Steps
   * are never deleted (her picks point at them); hiding is reversible (#2608:
   * a ready made stole has no colour, certificate or GI extras).
   */
  hidden: model.boolean().default(false),

  /**
   * The fibre inside this step's price (pashmina yarn in a stole): a
   * raw_materials row whose `unit_cost` is the market rate we track, and the
   * grams one piece uses. Shown to the buyer as "what's in the price"; it
   * never adds to the estimate, because the step's rate already includes it.
   */
  fibre_material_id: model.text().nullable(),
  fibre_grams: model.float().nullable(),

  /**
   * The hand work inside this step's price, for "what's in the price": days of
   * work for ONE piece at a day rate (brief currency), e.g. 12 days of sozni at
   * ₹450 a day. Like the fibre, a share of the step's figure, never added to it.
   * `work_label` names it ("Hand embroidery"); null = the step's technique.
   */
  work_label: model.text().nullable(),
  work_days: model.float().nullable(),
  work_day_rate: model.float().nullable(),

  choices: model.hasMany(() => PartnerQuoteBriefChoice, { mappedBy: "step" }),
})

export default PartnerQuoteBriefStep
