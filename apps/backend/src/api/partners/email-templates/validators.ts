import { z } from "@medusajs/framework/zod"

/** Settings → Emails: the partner's own wording for one email. */
export const UpdatePartnerEmailTemplateSchema = z
  .object({
    subject: z.string().trim().min(1).max(300),
    html_content: z.string().min(1).max(100_000),
  })
  .strict()
export type UpdatePartnerEmailTemplate = z.infer<typeof UpdatePartnerEmailTemplateSchema>

/** Preview / test: unsaved text is optional (else the saved wording is used). */
export const PreviewPartnerEmailTemplateSchema = z
  .object({
    subject: z.string().max(300).optional(),
    html_content: z.string().max(100_000).optional(),
  })
  .strict()
export type PreviewPartnerEmailTemplate = z.infer<typeof PreviewPartnerEmailTemplateSchema>

// Nothing to send; anything sent (an MCP `confirm`) is dropped.
export const ResetPartnerEmailTemplateSchema = z.object({})
