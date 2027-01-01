import { model } from "@medusajs/framework/utils"

import DesignInquiryQuestion from "./design-inquiry-question"
import DesignInquiryResponse from "./design-inquiry-response"
import { FABRIC_MODES } from "../lib/fabric-options"

/**
 * One act of asking partners what they can make for a design.
 *
 * Before a customer orders anything, a design is shown to several partners:
 * "do you have these colours?", "can you do this GSM?". Until now that exchange
 * lived in WhatsApp threads — what we asked was unrecoverable a week later, and
 * who ended up making the sample was decided from memory.
 *
 * One inquiry, many partners, one set of questions. That is the point: the
 * questions belong to the ASK, not to each thread, so two partners' answers are
 * comparable side by side.
 */
const DesignInquiry = model.define("design_inquiry", {
  id: model.id({ prefix: "dinq" }).primaryKey(),

  design_id: model.text().searchable(),

  title: model.text(),

  /** Free-text framing shown above the questions. */
  brief_note: model.text().nullable(),

  /**
   * media_file ids for what we SEND — reference images, spec sheets.
   *
   * On the inquiry rather than in each partner's thread, because the whole
   * value of recording the outbound half is being able to answer "what exactly
   * was this partner shown?" months later, and per-thread copies drift.
   */
  reference_media_ids: model.json().nullable(),

  /**
   * The `design_specifications.version` the questions were generated from.
   *
   * A spec is versioned and moves while sourcing is in progress. Without this,
   * an answer of "yes, we can do that" is unreadable — it does not say WHICH
   * "that" was agreed to.
   */
  spec_version: model.text().nullable(),

  status: model.enum(["open", "closed"]).default("open"),

  /**
   * #2753 S2c — `questions` is the admin sourcing round (#1531). `estimate` is
   * a PRODUCER partner asking makers for a price on their own design: no
   * question wizard, the ask is the structured `facets` below and each maker
   * answers with a firm estimate.
   */
  kind: model.enum(["questions", "estimate"]).default("questions"),

  /**
   * The producer partner who asked, for `estimate` inquiries. NULL for admin
   * rounds (`created_by` holds the admin). Only this partner may read the
   * makers' answers side by side.
   */
  requested_by_partner_id: model.text().nullable(),

  /**
   * What the designer is asking for, as data rather than prose, so past
   * estimates can be found again by what was asked (S2e):
   * { technique, style_text?, material?, size?, quantity, complexity?, finishes? }.
   */
  facets: model.json().nullable(),

  /**
   * #2935 — the estimate request this one comes AFTER, on the same design
   * (stitching, then embroidery). The later stage's maker run waits for the
   * earlier maker's pieces to reach them. NULL for a request that stands alone.
   */
  after_inquiry_id: model.text().nullable(),

  /**
   * `sample`: a first piece or a few, before the full order. `facets.quantity`
   * is then the SAMPLE's quantity (so price, bill, job and check work as for
   * any request) and `full_quantity` is what follows if it is approved.
   */
  purpose: model.enum(["production", "sample"]).default("production"),
  full_quantity: model.number().nullable(),

  /**
   * How this SAMPLE is priced, as it was when sent (inventory_orders
   * lib/sample-price.ts). All null: the way samples were priced before it.
   */
  sample_maker_bps: model.number().nullable(),
  sample_jyt_bps: model.number().nullable(),
  sample_pattern_fee: model.number().nullable(),

  /** How the materials in `facets` are used (lib/fabric-options.ts). Only a SAMPLE is ever other than `all`. */
  fabric_mode: model.enum([...FABRIC_MODES]).default("all"),
  /**
   * The stock item picked. `pick_one`: before accepting, and it can change until
   * the sample is paid for. `each`: the full order's, when the sample is approved.
   */
  picked_fabric_id: model.text().nullable(),
  picked_fabric_at: model.dateTime().nullable(),
  /** Whether JYT had enough of it when it was picked, so running out since can be told. Null = not known. */
  picked_fabric_in_stock: model.boolean().nullable(),

  /**
   * The approved sample request this full order came from. Unique, so one
   * sample can never become two orders.
   */
  sample_of_inquiry_id: model.text().nullable(),

  /**
   * A sample asked for AFTER a maker gave a full-order price: that answer. While
   * this sample is open the earlier price can be neither accepted nor paid.
   */
  sample_instead_of_response_id: model.text().nullable(),
  /**
   * Written, but no maker has been asked: the earlier acceptance is still being
   * taken back. Null = gone out. A row left here is repaired by
   * `repairHalfSentSamples` (lib/sample-first.ts).
   */
  waits_to_send_at: model.dateTime().nullable(),

  /**
   * The producer wants JYT to inspect the pieces, for a fee. It can change until
   * a price is accepted; from then on the job has it (inventory_orders).
   */
  jyt_inspection: model.boolean().default(false),

  /** Who pressed send: the producer, or JYT staff for them (`sent_by_user_id`). */
  sent_by: model.enum(["partner", "staff"]).default("partner"),
  sent_by_user_id: model.text().nullable(),

  /** Taken back before any price was accepted. The status is then `closed` too. */
  cancelled_at: model.dateTime().nullable(),
  cancelled_by: model.text().nullable(),
  cancel_reason: model.text().nullable(),

  created_by: model.text().nullable(),
  closed_at: model.dateTime().nullable(),

  metadata: model.json().nullable(),

  questions: model.hasMany(() => DesignInquiryQuestion, { mappedBy: "inquiry" }),
  responses: model.hasMany(() => DesignInquiryResponse, { mappedBy: "inquiry" }),
})
  .cascades({ delete: ["questions", "responses"] })
  .indexes([
    { on: ["design_id"], name: "idx_design_inquiry_design" },
    { on: ["requested_by_partner_id"], name: "idx_design_inquiry_requested_by" },
    {
      on: ["sample_of_inquiry_id"],
      name: "uniq_design_inquiry_sample_of",
      unique: true,
      where: "sample_of_inquiry_id IS NOT NULL AND deleted_at IS NULL",
    },
    {
      on: ["sample_instead_of_response_id"],
      name: "idx_design_inquiry_sample_instead_of",
      where: "sample_instead_of_response_id IS NOT NULL AND deleted_at IS NULL",
    },
  ])

export default DesignInquiry
