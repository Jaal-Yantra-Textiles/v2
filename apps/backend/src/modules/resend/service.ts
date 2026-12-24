import { AbstractNotificationProviderService, MedusaError } from "@medusajs/framework/utils"
import {
  Logger,
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types"
import { Resend } from "resend"
import React from "react"
import DefaultEmail from "./templates/default-email"
import {
  classifyRecipient,
  botSuppressionLog,
  BOT_SUPPRESSED_SEND_ID,
} from "../../lib/bot-recipients"
import {
  createSuppressionGuard,
} from "../../lib/email-suppression-lookup"
import { replyToFor } from "../../lib/email-senders"
import { resolvePartnerEmailSender } from "../../lib/partner-email-sender"

type InjectedDependencies = {
  logger: Logger
}

type ResendOptions = {
  api_key: string
  from: string
}

class ResendNotificationProviderService extends AbstractNotificationProviderService {
  static identifier = "resend"
  protected readonly resendClient: Resend
  protected readonly options: ResendOptions
  protected readonly logger: Logger
  protected readonly suppressionGuard: ReturnType<typeof createSuppressionGuard>
  // #343: the partner's own email account, when they added one. Both arrive
  // through the notification module's `dependencies`; absent → JYT default.
  protected readonly socials: any
  protected readonly encryption: any

  constructor(
    deps: InjectedDependencies,
    options: ResendOptions
  ) {
    super()
    const { logger } = deps
    this.resendClient = new Resend(options.api_key)
    this.options = options
    this.logger = logger
    this.socials = (deps as any).socials ?? null
    this.encryption = (deps as any).encryption ?? null
    this.suppressionGuard = createSuppressionGuard({
      // Arrives in the provider container because the notification module
      // declares `dependencies: ["email_suppression"]` — see the lookup module
      // and medusa-config.{dev,prod}.ts. #1339
      suppressionService: (deps as any).email_suppression,
      logger,
      provider: "resend",
      channel: (options as any).channels?.[0] ?? "email",
    })
  }

  static validateOptions(options: Record<any, any>) {
    if (!options.api_key) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Option `api_key` is required in the provider's options."
      )
    }
    if (!options.from) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Option `from` is required in the provider's options."
      )
    }
  }

  /** A Resend client for a partner's own key. Built per send: keys rotate. */
  protected clientFor(apiKey: string): Resend {
    return new Resend(apiKey)
  }

  async send(
    notification: ProviderSendNotificationDTO
  ): Promise<ProviderSendNotificationResultsDTO> {
    // Bot-recipient guard (#1333). Every email that leaves the platform passes
    // through a provider, so this is the one place the policy cannot be bypassed
    // by a new caller. Suppress, don't block — see src/lib/bot-recipients.ts.
    const botVerdict = classifyRecipient(notification.to)
    if (botVerdict.bot) {
      this.logger.warn(
        botSuppressionLog("resend", notification.to, notification.template, botVerdict)
      )
      return { id: BOT_SUPPRESSED_SEND_ID }
    }

    // Suppression ledger (#1339). Separate from the bot guard above: that one is
    // a pure domain rule, this one asks what the ledger says about this address
    // on THIS channel. Fails open and logs loudly — see the lookup module.
    const suppression = await this.suppressionGuard(
      notification.to,
      notification.template
    )
    if (suppression.suppress) {
      return { id: suppression.id }
    }

    let template: string | null = null
    let subject = "We have a message for you"
    let fromAddress = this.options.from // Default to environment variable

    // Check if processed template data was passed from workflow
    const templateData = notification.data as any
    if (templateData?._template_html_content && templateData?._template_processed) {
      template = templateData._template_html_content
      subject = templateData._template_subject || subject
      fromAddress = templateData._template_from || fromAddress

      this.logger.info(`Using processed database template for ${notification.template} with from: ${fromAddress}`)
    } else {
      // No processed template found — log a warning but still proceed.
      // The default React template is only used for system notifications
      // (password reset, order confirmation etc.) that don't have a DB template.
      // For newsletter/blog emails, the workflow should always attach _template_* data.
      this.logger.warn(
        `No processed database template found for "${notification.template}". ` +
        `Falling back to default template. If this is a newsletter email, ` +
        `ensure the email template exists in the database with is_active=true.`
      )
    }

    // #343: a partner's own Resend account sends their mail (store instance,
    // or a JYT send that names `_sender_partner_id`). Otherwise JYT's default.
    const own = await resolvePartnerEmailSender(
      { socials: this.socials, encryption: this.encryption, logger: this.logger },
      { partnerId: templateData?._sender_partner_id }
    )
    const client = own ? this.clientFor(own.api_key) : this.resendClient
    if (own) fromAddress = own.from

    const attachments = toResendAttachments((notification as any).attachments)

    // Replies: a send-only sender (updates.jaalyantra.com has no inbox) would
    // bounce a customer's reply. A template may name its own reply-to; else
    // EMAIL_REPLY_TO, else hello@jaalyantra.com.
    // A partner's own mail: replies go to the partner, never to JYT.
    const replyTo = own ? own.from : replyToFor(templateData?._template_reply_to)

    const commonOptions = {
      from: fromAddress,
      to: [notification.to],
      subject,
      replyTo,
      ...(attachments.length ? { attachments } : {}),
    }

    let emailOptions: any
    if (template && typeof template === "string") {
      // Use the pre-processed HTML template directly
      emailOptions = {
        ...commonOptions,
        html: template,
      }
    } else {
      // Use default React template with all data (filtered)
      const filteredData = notification.data ? 
        Object.keys(notification.data)
          .filter(key => !key.startsWith('_template_') && key !== '_sender_partner_id')
          .reduce((obj, key) => {
            obj[key] = (notification.data as any)[key]
            return obj
          }, {} as Record<string, any>) : {}
      
      emailOptions = {
        ...commonOptions,
        react: React.createElement(DefaultEmail, {
          subject,
          title: filteredData.title || "Jaal Yantra Textiles",
          message: filteredData.message || "Thank you for choosing Jaal Yantra Textiles.",
          data: filteredData,
        }),
      }
    }

    try {
      const { data, error } = await client.emails.send(emailOptions)

      if (error || !data) {
        const responseError: any = error
        const errorCode =
          responseError?.code ??
          responseError?.name ??
          responseError?.statusCode ??
          responseError?.status_code ??
          "unknown"

        ;(notification as any).provider_data = {
          ...(((notification as any).provider_data || {}) as Record<string, any>),
          error: {
            code: errorCode,
            message: responseError?.message ?? "unknown error",
          },
          failed_at: new Date().toISOString(),
        }

        if (error) {
          this.logger.error("Failed to send email", error)
        } else {
          this.logger.error("Failed to send email: unknown error")
        }

        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          `Failed to send email: ${errorCode} - ${
            responseError?.message ?? "unknown error"
          }`
        )
      }

      this.logger.info(`Email sent successfully with ID: ${data.id}`)
      return {
        id: data.id,
      }
    } catch (error) {
      ;(notification as any).provider_data = {
        ...(((notification as any).provider_data || {}) as Record<string, any>),
        error: {
          message: error instanceof Error ? error.message : String(error),
        },
        failed_at: new Date().toISOString(),
      }
      this.logger.error("Failed to send email")
      // Re-throw the error to properly mark notification as failed
      throw error
    }
  }
}

export default ResendNotificationProviderService

/**
 * #2532: Medusa hands attachments to the provider with base64 `content` and
 * snake_case `content_type`; Resend takes the same base64 string and wants
 * `contentType`. Entries without a name or content are dropped rather than
 * sent as empty files.
 */
export function toResendAttachments(
  attachments: Array<{ filename?: string | null; content?: string | null; content_type?: string | null }> | null | undefined
): Array<{ filename: string; content: string; contentType?: string }> {
  return (attachments ?? [])
    .filter((a) => !!a?.filename && !!a?.content)
    .map((a) => ({
      filename: a.filename as string,
      content: a.content as string,
      ...(a.content_type ? { contentType: a.content_type } : {}),
    }))
}
