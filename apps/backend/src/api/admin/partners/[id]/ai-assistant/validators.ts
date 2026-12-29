import { z } from "@medusajs/framework/zod"

import { claudeApiKey } from "../../../../partners/providers/validators"

export const AdminPartnerAiAssistantSchema = z
  .object({
    /** Claude paid by JYT, on or off for this partner. */
    enabled: z.boolean().optional(),
    /** This partner's monthly limit in USD; null = the standard one. */
    limit_usd: z.number().min(0).max(2000).nullable().optional(),
  })
  .strict()
export type AdminPartnerAiAssistant = z.infer<typeof AdminPartnerAiAssistantSchema>

export const AdminPartnerClaudeKeySchema = z.object({ api_key: claudeApiKey }).strict()
export type AdminPartnerClaudeKey = z.infer<typeof AdminPartnerClaudeKeySchema>
