import { createWorkflow, transform } from "@medusajs/framework/workflows-sdk"
import { sendNotificationEmailStep } from "../steps/send-notification-email"
import { fetchEmailTemplateStep } from "../steps/fetch-email-template"

export const sendPasswordResetWorkflow = createWorkflow(
  { name: "send-password-reset-email", store: true },
  (input: { email: string; resetUrl: string; storeName?: string | null }) => {
    // `store_name` is the partner store the customer asked from ("" for the
    // main store and for partner/admin/investor resets). The template may use
    // it; `reset_url` is the only variable it needs.
    const emailData = transform({ input }, (d) => ({
      reset_url: d.input.resetUrl,
      store_name: d.input.storeName || "",
    }))

    const templateData = fetchEmailTemplateStep({
      templateKey: "password-reset",
      data: emailData as unknown as Record<string, any>,
    })

    const emailWithTemplate = transform({ input, emailData, templateData }, (d) => ({
      to: d.input.email,
      template: "password-reset",
      data: d.emailData,
      templateData: d.templateData,
    }))

    sendNotificationEmailStep(emailWithTemplate as any)
  }
)
