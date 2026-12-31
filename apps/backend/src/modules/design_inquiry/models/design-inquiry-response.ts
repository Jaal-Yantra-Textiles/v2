import { model } from "@medusajs/framework/utils"

import DesignInquiry from "./design-inquiry"
import DesignInquiryAnswer from "./design-inquiry-answer"

/** One partner's reply to one inquiry. */
const DesignInquiryResponse = model.define("design_inquiry_response", {
  id: model.id({ prefix: "dinqr" }).primaryKey(),

  inquiry: model.belongsTo(() => DesignInquiry, { mappedBy: "responses" }),

  partner_id: model.text().searchable(),

  /**
   * `with_changes` is the answer that matters most and the one a yes/no would
   * have thrown away: "not in that GSM, but I can do 90" is how a design
   * actually develops. Nullable until they submit — a response row exists from
   * the moment they are invited, so a partner who never answers is visible as
   * silence rather than absent from the comparison entirely.
   */
  verdict: model
    .enum(["can_make", "cannot_make", "with_changes"])
    .nullable(),

  lead_time_days: model.number().nullable(),

  indicative_price: model.bigNumber().nullable(),
  currency_code: model.text().nullable(),

  notes: model.text().nullable(),

  /**
   * #2753 S2c — a maker's ESTIMATE (only on `kind: estimate` inquiries).
   * `indicative_price` above holds the total; these say how it was built:
   * unit_price × quantity + setup_fee. `firm_until` is 14 days after the
   * maker submits (founder 2026-12-04): accepted before then, that price
   * stands.
   */
  quantity: model.number().nullable(),
  unit: model.text().nullable(),
  unit_price: model.bigNumber().nullable(),
  setup_fee: model.bigNumber().nullable(),
  firm_until: model.dateTime().nullable(),

  /** On a sample: what the maker (or our staff) says the one-time pattern costs. Null = the request's own figure. */
  pattern_fee: model.number().nullable(),
  pattern_fee_given_at: model.dateTime().nullable(),
  /** The staff user who set it. */
  pattern_fee_set_by: model.text().nullable(),
  /** When the producer picks one fabric: the ones this maker charges differently for, [{ inventory_item_id, unit_price }]. */
  fabric_prices: model.json().nullable(),

  /**
   * What the maker's own rate card said when the request arrived — the
   * figures their form was pre-filled with — so "the maker changed their
   * price" is visible, and S2e can learn from the gap without ever
   * rewriting their card. { rate_id, unit, unit_price, setup_fee,
   * lead_days, total, fits_quantity } or null when no rate matched.
   */
  prefill: model.json().nullable(),

  /** On a sample request: the same, for the FULL order's quantity. */
  full_prefill: model.json().nullable(),

  /**
   * The packed parcel for all the pieces asked for, as the maker weighed it:
   * { weight_grams, length, breadth, height }. Null = not known, never guessed.
   */
  parcel: model.json().nullable(),

  /**
   * #2753 S2d — the producer took THIS estimate. Set once; the run it became
   * is `production_run_id` (the maker's run, a child of the producer's). If
   * the maker then declines that run, both are cleared again so the producer
   * can take another firm estimate.
   */
  accepted_at: model.dateTime().nullable(),
  /** The same maker gave a new full-order price with a sample: this one is closed for good. */
  replaced_at: model.dateTime().nullable(),
  production_run_id: model.text().nullable(),

  /** How this answer arrived — see PartnerCapabilitySample.source. */
  channel: model
    .enum(["wizard", "assistant", "whatsapp", "admin"])
    .default("wizard"),

  invited_at: model.dateTime().nullable(),
  submitted_at: model.dateTime().nullable(),

  metadata: model.json().nullable(),

  answers: model.hasMany(() => DesignInquiryAnswer, { mappedBy: "response" }),
})
  .cascades({ delete: ["answers"] })
  .indexes([
    { on: ["inquiry_id"], name: "idx_design_inquiry_response_inquiry" },
    { on: ["partner_id"], name: "idx_design_inquiry_response_partner" },
    {
      on: ["inquiry_id", "partner_id"],
      name: "uniq_design_inquiry_response_partner",
      unique: true,
    },
  ])

export default DesignInquiryResponse
