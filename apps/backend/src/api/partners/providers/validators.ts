import { z } from "@medusajs/framework/zod"

import {
  PARTNER_AI_PROVIDERS,
  PARTNER_EMAIL_PROVIDERS,
  PARTNER_SHIPPING_PROVIDERS,
} from "../../../modules/socials/lib/partner-providers"

/**
 * #343 — a partner's own provider account.
 *  - email: Resend only for now: it is the account JYT itself sends with, so
 *    the partner's mail goes the same way.
 *  - shipping: their own Delhivery (B2C) API token, test or live.
 *  - ai: their own Claude key, for their assistant.
 */
const apiKey = z.string().trim().min(8).max(512)
/** An Anthropic API key. The prefix check catches a pasted wrong key early. */
export const claudeApiKey = apiKey.refine((v) => /^sk-ant-\S+$/.test(v), {
  message: "This does not look like a Claude API key. It starts with sk-ant-",
})
const fromEmail = z.string().trim().email().max(254)
const fromName = z.string().trim().max(100).nullable()
const shippingMode = z.enum(["test", "live"])

/** Use it from now on. The first account of a kind is used either way. */
const makeDefault = z.boolean().optional()

const EmailProviderSchema = z.object({
  category: z.literal("email"),
  provider: z.enum(PARTNER_EMAIL_PROVIDERS),
  api_key: apiKey,
  from_email: fromEmail,
  from_name: fromName.optional(),
  make_default: makeDefault,
})

const ShippingProviderSchema = z.object({
  category: z.literal("shipping"),
  provider: z.enum(PARTNER_SHIPPING_PROVIDERS),
  api_key: apiKey,
  mode: shippingMode.optional(),
  make_default: makeDefault,
})

const AiProviderSchema = z.object({
  category: z.literal("ai"),
  provider: z.enum(PARTNER_AI_PROVIDERS),
  api_key: claudeApiKey,
  make_default: makeDefault,
})

export const CreatePartnerProviderSchema = z.discriminatedUnion("category", [
  EmailProviderSchema,
  ShippingProviderSchema,
  AiProviderSchema,
])
export type CreatePartnerProvider = z.infer<typeof CreatePartnerProviderSchema>
export type CreateEmailProvider = z.infer<typeof EmailProviderSchema>
export type CreateShippingProvider = z.infer<typeof ShippingProviderSchema>

export const UpdatePartnerProviderSchema = z.object({
  // Blank or missing = keep the saved key.
  api_key: apiKey.optional().or(z.literal("").transform(() => undefined)),
  from_email: fromEmail.optional(),
  from_name: fromName.optional(),
  // Shipping rows only: Delhivery's test (staging) or live host.
  mode: shippingMode.optional(),
  status: z.enum(["active", "inactive"]).optional(),
})
export type UpdatePartnerProvider = z.infer<typeof UpdatePartnerProviderSchema>

/** "Make default" and "Test" send nothing. */
export const PartnerProviderActionSchema = z.object({})
