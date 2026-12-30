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
  /** Empty = "we're exploring partners for this". */
  choices: z.array(ChoiceSchema).default([]),
})

const OptionSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional().nullable(),
  /** What the buyer can tell HER customers. True statements only. */
  story: z.string().max(1000).optional().nullable(),
  steps: z.array(StepSchema).min(1),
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
    sample_ids: z.array(z.string().min(1)).optional(),
    note: z.string().nullable().optional(),
  })
  .refine((b) => b.rate_id !== undefined || b.sample_ids !== undefined || b.note !== undefined, {
    message: "Send rate_id, sample_ids or note",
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
    message: "Send at least one of label, note, lead_days, qty_per_piece, per_order, hidden, fibre_material_id, fibre_grams, work_label, work_days, work_day_rate",
  })
export type AdminUpdateQuoteBriefStepReqType = z.infer<typeof AdminUpdateQuoteBriefStepReq>

/** Add a question to an existing brief. Same link, same answers. */
export const AdminAddQuoteBriefQuestionReq = QuestionSchema.extend({
  /** Only these styles ask it; null = every style. */
  option_ids: z.array(z.string().min(1)).min(1).nullable().optional(),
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
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), {
    message: "Send at least one of label, help, kind, options, allow_custom, required, option_ids",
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
  /** true = "Send my brief"; false/omitted = save progress. */
  submit: z.boolean().optional(),
})
export type StoreSubmitQuoteBriefReqType = z.infer<typeof StoreSubmitQuoteBriefReq>
