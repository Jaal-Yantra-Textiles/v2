import { z } from "@medusajs/framework/zod"

import { PARTNER_EMAIL_PROVIDERS } from "../../../modules/socials/lib/partner-providers"

/**
 * #343 — a partner's own email account. Resend only for now: it is the
 * account JYT itself sends with, so the partner's mail goes the same way.
 */
const apiKey = z.string().trim().min(8).max(512)
const fromEmail = z.string().trim().email().max(254)
const fromName = z.string().trim().max(100).nullable()

export const CreatePartnerProviderSchema = z.object({
  category: z.literal("email"),
  provider: z.enum(PARTNER_EMAIL_PROVIDERS),
  api_key: apiKey,
  from_email: fromEmail,
  from_name: fromName.optional(),
})
export type CreatePartnerProvider = z.infer<typeof CreatePartnerProviderSchema>

export const UpdatePartnerProviderSchema = z.object({
  // Blank or missing = keep the saved key.
  api_key: apiKey.optional().or(z.literal("").transform(() => undefined)),
  from_email: fromEmail.optional(),
  from_name: fromName.optional(),
  status: z.enum(["active", "inactive"]).optional(),
})
export type UpdatePartnerProvider = z.infer<typeof UpdatePartnerProviderSchema>
