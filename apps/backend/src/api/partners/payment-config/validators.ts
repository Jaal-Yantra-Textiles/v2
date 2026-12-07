import { z } from "zod"

/**
 * #2717 — a partner's own payment account. PayU only: Stripe partners connect
 * through Stripe Connect (POST /partners/payment-config/stripe-connect); a
 * pasted Stripe secret key was stored but never used by checkout, so it is no
 * longer accepted.
 */
const PayuCredentials = z.object({
  merchant_key: z.string().trim().min(1).optional(),
  merchant_salt: z.string().trim().min(1).optional(),
  mode: z.enum(["test", "live"]).optional(),
})

export const CreatePaymentConfigSchema = z.object({
  provider_id: z.literal("pp_payu_payu"),
  credentials: PayuCredentials.extend({
    merchant_key: z.string().trim().min(1),
    merchant_salt: z.string().trim().min(1),
  }),
  is_active: z.boolean().optional(),
  metadata: z.record(z.string(), z.any()).optional(),
})

export const UpdatePaymentConfigSchema = z.object({
  // Partial: a field left out keeps its stored value (the salt is never wiped
  // by an update that only changes `mode`).
  credentials: PayuCredentials.optional(),
  is_active: z.boolean().optional(),
  metadata: z.record(z.string(), z.any()).optional(),
})
