import { z } from "@medusajs/framework/zod"

import { RESERVED_CREDIT_LINE_REFERENCES, isReservedCreditLineReference } from "./rules"

/**
 * Request bodies for scoped store credit, shared by the admin, partner and
 * store routes (bound in `src/api/middlewares.ts`).
 *
 * `preview` (not dry_run: the MCP dispatcher eats dry_run and never calls the
 * route) changes nothing. A real give or void must carry `confirm: true`.
 */

const base = {
  /** The customer's email address. A customer row is created when there is none; no login is. */
  email: z.string().trim().email().max(320),
  /** The credit in major units (500 for ₹500). */
  amount: z.number().positive().max(10_000_000),
  /** Shown to the customer in the email. */
  note: z.string().trim().max(1000).optional(),
  /** ISO date-time after which the credit no longer works. Omit for no expiry. */
  expires_at: z.string().trim().min(1).max(40).optional(),
  /** Email the customer. Defaults to true. */
  notify_customer: z.boolean().optional(),
  preview: z.boolean().optional(),
  confirm: z.boolean().optional(),
  /**
   * The caller's own retry key (any unique string, e.g. a UUID). A real give
   * that repeats a key returns the first credit and gives nothing new, so a
   * retry after a dropped connection cannot give twice.
   */
  idempotency_key: z.string().trim().min(8).max(120).optional(),
}

export const adminGiveStoreCreditSchema = z
  .object({
    ...base,
    /** `network` = JYT pays, works on JYT's stores and partner stores that accept it. `partner` = that partner pays, their store only. */
    scope: z.enum(["network", "partner"]),
    /** Required for `scope: "partner"`, refused otherwise. */
    partner_id: z.string().trim().min(1).optional(),
    /** Only `inr` for now. */
    currency_code: z.string().trim().min(3).max(3).optional(),
  })
  .strict()
export type AdminGiveStoreCreditBody = z.infer<typeof adminGiveStoreCreditSchema>

/** A partner gives credit for their own store only: no scope, no partner id, no currency to choose. */
export const partnerGiveStoreCreditSchema = z.object(base).strict()
export type PartnerGiveStoreCreditBody = z.infer<typeof partnerGiveStoreCreditSchema>

export const voidStoreCreditSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
    preview: z.boolean().optional(),
    confirm: z.boolean().optional(),
  })
  .strict()
export type VoidStoreCreditBody = z.infer<typeof voidStoreCreditSchema>

export const partnerStoreCreditSettingsSchema = z.object({ accepts_network_credit: z.boolean() }).strict()
export type PartnerStoreCreditSettingsBody = z.infer<typeof partnerStoreCreditSettingsSchema>

/** `amount` omitted = use as much credit as the order allows. */
export const storeApplyCreditSchema = z.object({ amount: z.number().positive().optional() }).strict()
export type StoreApplyCreditBody = z.infer<typeof storeApplyCreditSchema>

export const GIVE_NEEDS_CONFIRM =
  "Giving store credit creates money the customer can spend and emails them. Run with preview:true first, then pass confirm:true."
export const VOID_NEEDS_CONFIRM =
  "Cancelling a store credit takes away what the customer has left of it. Run with preview:true first, then pass confirm:true."

export const RESERVED_REFERENCE_MESSAGE =
  `A credit line with reference ${RESERVED_CREDIT_LINE_REFERENCES.map((r) => `"${r}"`).join(" or ")} ` +
  "can only be written by checkout itself. Use another reference (for example \"refund\")."

/**
 * POST /partners/orders/:id/credit-lines. The route used to spread the raw
 * body into the order module, so a partner could write ANY credit line on
 * their own order, including one that looks like store credit or a gift card
 * being spent. Only these four fields pass, and the references the loyalty
 * plugin acts on are refused.
 */
export const partnerOrderCreditLineSchema = z
  .object({
    amount: z.number().finite(),
    reference: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine((v) => !isReservedCreditLineReference(v), { message: RESERVED_REFERENCE_MESSAGE }),
    reference_id: z.string().trim().min(1).max(200),
    metadata: z.record(z.string(), z.unknown()).nullish(),
  })
  .strict()
export type PartnerOrderCreditLineBody = z.infer<typeof partnerOrderCreditLineSchema>
