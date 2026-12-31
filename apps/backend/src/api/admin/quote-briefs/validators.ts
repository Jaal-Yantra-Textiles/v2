import { z } from "@medusajs/framework/zod"

import { BRIEF_QUESTION_KINDS } from "../../../modules/partner-quote/lib/brief-answers"
import { TECHNIQUE_SLUGS } from "../../../modules/partner_capability/lib/techniques"

const ChoiceSchema = z.object({
  partner_id: z.string().min(1),
  /** A partner_capability_rate id; omit for "we'll confirm". */
  rate_id: z.string().min(1).optional().nullable(),
  sample_ids: z.array(z.string().min(1)).optional(),
  note: z.string().optional().nullable(),
})

const StepSchema = z.object({
  label: z.string().min(1),
  kind: z.enum(["fabric", "process"]).optional(),
  technique: z.enum(TECHNIQUE_SLUGS).optional().nullable(),
  qty_per_piece: z.number().positive().optional().nullable(),
  note: z.string().optional().nullable(),
  /** Days for this step on the order, when the rate doesn't say. */
  lead_days: z.number().int().positive().max(365).optional().nullable(),
  /** An extra the buyer may add; counted in the estimate only when she does. */
  optional: z.boolean().optional(),
  /** Charged once for the order (₹500 per colour = one dye lot), not per piece. */
  per_order: z.boolean().optional(),
  /** A raw material (pashmina yarn) inside this step's price, with its tracked ₹/kg. */
  fibre_material_id: z.string().min(1).optional().nullable(),
  /** Grams of that fibre in one piece. */
  fibre_grams: z.number().positive().max(100_000).optional().nullable(),
  /** The part of the style this step is for (qbpart_...); omit = the whole order. */
  part_id: z.string().min(1).optional().nullable(),
  /** Empty = "we're exploring partners for this". */
  choices: z.array(ChoiceSchema).default([]),
})

const OptionSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional().nullable(),
  /** What the buyer can tell HER customers. True statements only. */
  story: z.string().max(1000).optional().nullable(),
  /** Parts are added to a brief that exists, so its first steps are in none. */
  steps: z.array(StepSchema.omit({ part_id: true })).min(1),
})

const QuestionSchema = z.object({
  key: z.string().min(1).regex(/^[a-z0-9_]+$/, "lower_snake_case"),
  label: z.string().min(1),
  help: z.string().optional().nullable(),
  kind: z.enum(BRIEF_QUESTION_KINDS),
  options: z.array(z.string().min(1).max(200)).max(100).optional().nullable(),
  required: z.boolean().optional(),
  /** choice / multi_choice: a note on each pick, and an "Other" of her own. */
  allow_custom: z.boolean().optional(),
})

export const AdminCreateQuoteBriefReq = z.object({
  partner_id: z.string().min(1),
  title: z.string().min(1),
  intro: z.string().optional().nullable(),
  destination_country_code: z.string().length(2),
  currency_code: z.string().length(3).optional(),
  sample_quantity: z.number().int().positive().optional().nullable(),
  sample_days: z.number().int().positive().max(365).optional().nullable(),
  customer_id: z.string().optional().nullable(),
  buyer_email: z.string().email().optional().nullable(),
  recipient_name: z.string().optional().nullable(),
  recipient_company: z.string().optional().nullable(),
  options: z.array(OptionSchema).min(1),
  /** Omit to use the default made-to-order questions. */
  questions: z.array(QuestionSchema).optional(),
})
export type AdminCreateQuoteBriefReqType = z.infer<typeof AdminCreateQuoteBriefReq>

export const AdminUpdateQuoteBriefReq = z.object({
  title: z.string().min(1).optional(),
  intro: z.string().optional().nullable(),
  sample_quantity: z.number().int().positive().optional().nullable(),
  sample_days: z.number().int().positive().max(365).optional().nullable(),
  /** The prices already include delivery: the shop page says so, and that tax is added. */
  delivery_included: z.boolean().optional(),
  /** GST in percent, shown as its own line on a style with parts. null = say "tax" and no number. */
  gst_rate: z.number().positive().max(100).nullable().optional(),
  /** The deposit for this buyer, put on the quote made from the brief. null = 30%. */
  deposit_pct: z.number().int().min(0).max(100).nullable().optional(),
  balance_trigger: z.enum(["dispatch", "sample_approved", "manual"]).nullable().optional(),
  buyer_email: z.string().trim().email().nullable().optional(),
  destination_postal_code: z.string().trim().min(1).max(20).nullable().optional(),
  destination_city: z.string().trim().min(1).max(120).nullable().optional(),
  /** Send the quote as soon as the buyer submits, when every check passes. Off by default. */
  auto_quote: z.boolean().optional(),
  auto_quote_with_notes: z.boolean().optional(),
  /** The most it may come to, with GST. It never goes by itself without one. */
  auto_quote_max_total: z.number().positive().max(100_000_000).nullable().optional(),
  status: z.enum(["draft", "open", "submitted", "sampling", "quoted", "closed"]).optional(),
  quote_id: z.string().optional().nullable(),
})

/**
 * Attach, swap or clear a partner's rate on one brief choice (null = back to
 * "we'll confirm"). Omitted fields are left as they are.
 */
export const AdminUpdateQuoteBriefChoiceReq = z
  .object({
    rate_id: z.string().min(1).nullable().optional(),
    /** What this partner charges us. Staff only: it gives the margin and is never shown to the buyer. */
    cost_rate_id: z.string().min(1).nullable().optional(),
    sample_ids: z.array(z.string().min(1)).optional(),
    note: z.string().nullable().optional(),
  })
  .refine((b) => b.rate_id !== undefined || b.cost_rate_id !== undefined || b.sample_ids !== undefined || b.note !== undefined, {
    message: "Send rate_id, cost_rate_id, sample_ids or note",
  })
export type AdminUpdateQuoteBriefChoiceReqType = z.infer<typeof AdminUpdateQuoteBriefChoiceReq>

/** Change one style (option) of an existing brief. Omitted fields are left as they are. */
export const AdminUpdateQuoteBriefOptionReq = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    /** true = off the buyer's page entirely; false = shown again. */
    hidden: z.boolean().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "Send at least one of title, description, hidden",
  })
export type AdminUpdateQuoteBriefOptionReqType = z.infer<typeof AdminUpdateQuoteBriefOptionReq>

const partFields = {
  title: z.string().trim().min(1).max(120),
  quantity: z.number().int().positive().max(1_000_000),
  /** The buyer may change the quantity, but not below this. null = fixed. */
  min_quantity: z.number().int().positive().max(1_000_000).nullable(),
  /** In words: "70 x 200 cm". */
  size: z.string().trim().min(1).max(120).nullable(),
  position: z.number().int().min(0).max(1_000),
  /** For the quote. The buyer never sees these three. */
  unit_weight_grams: z.number().int().positive().max(1_000_000).nullable(),
  hs_code: z.string().trim().regex(/^\d{4,8}$/, "4 to 8 digits").nullable(),
  handmade_shawl: z.boolean(),
}

/** Add a part (a kind of piece with its own quantity) to one style of an existing brief. */
export const AdminAddQuoteBriefPartReq = z.object({
  title: partFields.title,
  quantity: partFields.quantity,
  min_quantity: partFields.min_quantity.optional(),
  size: partFields.size.optional(),
  position: partFields.position.optional(),
  unit_weight_grams: partFields.unit_weight_grams.optional(),
  hs_code: partFields.hs_code.optional(),
  handmade_shawl: partFields.handmade_shawl.optional(),
})
export type AdminAddQuoteBriefPartReqType = z.infer<typeof AdminAddQuoteBriefPartReq>

/** Change one part of an existing brief. Omitted fields are left as they are. */
export const AdminUpdateQuoteBriefPartReq = z
  .object({ ...partFields, hidden: z.boolean() })
  .partial()
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "Send at least one of title, quantity, min_quantity, size, position, unit_weight_grams, hs_code, handmade_shawl, hidden",
  })
export type AdminUpdateQuoteBriefPartReqType = z.infer<typeof AdminUpdateQuoteBriefPartReq>

/** Add a step to one option of an existing brief. Same link, same answers. */
export const AdminAddQuoteBriefStepReq = StepSchema.extend({
  /** 0-based slot among the option's steps; omit = last. */
  position: z.number().int().min(0).optional(),
})
export type AdminAddQuoteBriefStepReqType = z.infer<typeof AdminAddQuoteBriefStepReq>

/**
 * Change one step of an existing brief: its wording, days, or the fibre inside
 * its price. Same link, same answers. Omitted fields are left as they are.
 */
export const AdminUpdateQuoteBriefStepReq = z
  .object({
    label: z.string().min(1).optional(),
    note: z.string().nullable().optional(),
    lead_days: z.number().int().positive().max(365).nullable().optional(),
    qty_per_piece: z.number().positive().nullable().optional(),
    per_order: z.boolean().optional(),
    /** The part of the style this step is for; null = the whole order. */
    part_id: z.string().min(1).nullable().optional(),
    /** Take the step off her page (and out of every figure) without deleting it. */
    hidden: z.boolean().optional(),
    fibre_material_id: z.string().min(1).nullable().optional(),
    fibre_grams: z.number().positive().max(100_000).nullable().optional(),
    /** The hand work inside the step's price: what it is, days per piece, rate a day. */
    work_label: z.string().min(1).nullable().optional(),
    work_days: z.number().positive().max(1_000).nullable().optional(),
    work_day_rate: z.number().positive().nullable().optional(),
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "Send at least one of label, note, lead_days, qty_per_piece, per_order, part_id, hidden, fibre_material_id, fibre_grams, work_label, work_days, work_day_rate",
  })
export type AdminUpdateQuoteBriefStepReqType = z.infer<typeof AdminUpdateQuoteBriefStepReq>

const partQuestionFields = {
  /** Ask it inside this part's card (qbpart_...). Not with option_ids. */
  part_id: z.string().min(1).nullable().optional(),
  /** colours: only the preset colours may be picked. */
  only_listed: z.boolean().optional(),
  /** colours in a part: the pieces must add up to the part's quantity before the brief can be sent. */
  must_add_up: z.boolean().optional(),
}

/** Add a question to an existing brief. Same link, same answers. */
export const AdminAddQuoteBriefQuestionReq = QuestionSchema.extend({
  /** Only these styles ask it; null = every style. */
  option_ids: z.array(z.string().min(1)).min(1).nullable().optional(),
  ...partQuestionFields,
  /** 0-based slot among the questions; omit = last. */
  position: z.number().int().min(0).optional(),
})
export type AdminAddQuoteBriefQuestionReqType = z.infer<typeof AdminAddQuoteBriefQuestionReq>

/** Change one question of a live brief. The key stays; her answer stays, or the change is refused. */
export const AdminUpdateQuoteBriefQuestionReq = z
  .object({
    label: z.string().min(1).optional(),
    help: z.string().nullable().optional(),
    kind: z.enum(BRIEF_QUESTION_KINDS).optional(),
    options: z.array(z.string().min(1).max(200)).min(1).max(100).nullable().optional(),
    allow_custom: z.boolean().optional(),
    required: z.boolean().optional(),
    /** Only these styles ask it; null = every style. */
    option_ids: z.array(z.string().min(1)).min(1).nullable().optional(),
    ...partQuestionFields,
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "Send at least one of label, help, kind, options, allow_custom, required, option_ids, part_id, only_listed, must_add_up",
  })
export type AdminUpdateQuoteBriefQuestionReqType = z.infer<typeof AdminUpdateQuoteBriefQuestionReq>

/** Add a partner to one step of an existing brief. Same link, same answers. */
export const AdminAddQuoteBriefChoiceReq = ChoiceSchema
export type AdminAddQuoteBriefChoiceReqType = z.infer<typeof AdminAddQuoteBriefChoiceReq>

export const AdminOpenQuoteBriefReq = z.object({
  ttl_days: z.number().int().positive().max(365).optional(),
  /** Email the new link to the brief's buyer_email. Off unless asked. */
  email_buyer: z.boolean().optional(),
})

export const AdminPostQuoteBriefUpdateReq = z.object({
  kind: z.enum(["note", "sample", "price"]).optional(),
  message: z.string().min(1),
  media_urls: z.array(z.string().url()).optional(),
})

/** One artwork file, base64, from the brief page (via the storefront server). */
export const StoreBriefFileReq = z.object({
  question_key: z.string().min(1),
  name: z.string().min(1).max(200),
  type: z.string().min(1),
  /** base64, no data: prefix. */
  content_base64: z.string().min(1),
})

/** What the buyer sends from the brief page. */
export const StoreSubmitQuoteBriefReq = z.object({
  /** question key → answer. Validated per question kind. */
  answers: z.record(z.string(), z.unknown()).optional(),
  /** option ids she is interested in (replaces the previous set). */
  selected_option_ids: z.array(z.string()).optional(),
  /** step id → choice id (her pick of partner for that step). */
  step_choices: z.record(z.string(), z.string().nullable()).optional(),
  /** optional step id → whether she wants that extra. */
  step_included: z.record(z.string(), z.boolean()).optional(),
  /** part id → pieces, on a part where staff let the buyer choose. */
  part_quantities: z.record(z.string(), z.number().int().positive().max(100_000)).optional(),
  /** `price_version` of the brief the page is showing. */
  price_version: z.string().max(100).optional(),
  /** true = "Send my brief"; false/omitted = save progress. */
  submit: z.boolean().optional(),
})
export type StoreSubmitQuoteBriefReqType = z.infer<typeof StoreSubmitQuoteBriefReq>

/** "Make a quote". `refill` takes the buyer's latest answers into a draft that is already open. */
export const AdminMakeBriefQuoteReq = z.object({ refill: z.boolean().optional() })
export type AdminMakeBriefQuoteReqType = z.infer<typeof AdminMakeBriefQuoteReq>
