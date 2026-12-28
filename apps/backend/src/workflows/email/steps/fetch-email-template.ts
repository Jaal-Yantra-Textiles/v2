import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { prepareEmail } from "../../../lib/partner-email-templates/prepare-email"
import { registerEmailTemplateHelpers } from "../../../lib/email/template-helpers"

// Kept for the existing importers.
export { registerEmailTemplateHelpers }

// Step to fetch and process email template data from database.
// Throws when the template is not found — emails must always use the DB template,
// never fall back to a provider default. The workflow will fail and surface the
// error so the admin can fix the template and retry.
export const fetchEmailTemplateStep = createStep(
  { name: "fetch-email-template", store: true },
  async (input: { templateKey: string; data?: Record<string, any>; locale?: string }, { container }) => {
    const processedTemplateData = await prepareEmail(container, input)
    console.log(`[fetch-email-template] Processed template "${input.templateKey}" successfully`)
    return new StepResponse(processedTemplateData)
  }
)
