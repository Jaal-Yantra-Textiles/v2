import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/types"
import { EmailAttachment, ProcessedEmailTemplateData } from "../types"
import { CART_ABANDONED_TEMPLATE, orderPlacedSinceCart } from "../../../lib/cart-recovery-guard"

interface SendNotificationEmailInput {
  to: string
  template: string
  data?: Record<string, any>
  // Notification channel → provider mapping (prod):
  //   "email" → Resend · "email_partner" → Maileroo · "email_bulk" → Mailjet
  // Defaults to "email" so existing callers are unaffected.
  channel?: string
  attachments?: EmailAttachment[]
}

export const sendNotificationEmailStep = createStep(
  { name: "send-notification-email", store: true },
  async (input: SendNotificationEmailInput & { templateData?: ProcessedEmailTemplateData | null }, { container }) => {
    const notificationService = container.resolve(Modules.NOTIFICATION) as INotificationModuleService

    // A buyer who retried payment leaves older carts behind the one that
    // became the order; never send them "you left something in your cart".
    if (input.template === CART_ABANDONED_TEMPLATE) {
      const bought = await orderPlacedSinceCart(container, { to: input.to, data: input.data })
      if (bought) {
        const logger: any = container.resolve("logger")
        logger?.info?.(
          `[send-notification-email] skipped cart-abandoned to ${input.to}: order ${bought.display_id ?? bought.order_id} placed since that cart`
        )
        return new StepResponse({ id: null, skipped: true, reason: "order_placed_since_cart" } as any, { notificationId: null } as any)
      }
    }

    // Prepare the data to send to the notification service
    const notificationData = {
      ...input.data,
      // Include processed template data if available
      ...(input.templateData && {
        _template_subject: input.templateData.subject,
        _template_html_content: input.templateData.html_content,
        _template_from: input.templateData.from,
        _template_processed: input.templateData.processed,
      }),
      // A dedicated store's reply address, unless the sender named its own.
      ...(input.templateData?.reply_to && !(input.data as any)?._template_reply_to
        ? { _template_reply_to: input.templateData.reply_to }
        : {}),
      // A shared partner's buyer email goes from their own sender when they
      // set one (Settings → Providers); otherwise JYT's, as before.
      ...(input.templateData?.sender_partner_id && !(input.data as any)?._sender_partner_id
        ? { _sender_partner_id: input.templateData.sender_partner_id }
        : {}),
    }


    const result = await notificationService.createNotifications({
      to: input.to,
      channel: input.channel || "email",
      template: input.template,
      data: notificationData,
      ...(input.attachments?.length
        ? {
            attachments: input.attachments.map((a) => ({
              filename: a.filename,
              content: a.content,
              content_type: a.content_type,
            })),
          }
        : {}),
    })

    return new StepResponse(result, { notificationId: result.id })
  }
)
