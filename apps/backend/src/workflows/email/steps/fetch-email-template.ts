import { createStep, StepResponse } from "@medusajs/framework/workflows-sdk"
import { EMAIL_TEMPLATES_MODULE } from "../../../modules/email_templates"
import EmailTemplatesService from "../../../modules/email_templates/service"
import * as Handlebars from "handlebars"
import type { ProcessedEmailTemplateData } from "../types"
import { storeEmailSendContext } from "../../../lib/store-email-templates/send-context"

let templateHelpersRegistered = false

export const registerEmailTemplateHelpers = () => {
  if (templateHelpersRegistered) {
    return
  }

  Handlebars.registerHelper("formatDate", function (value: any, options: Handlebars.HelperOptions) {
    try {
      const locale = options?.hash?.locale || "en-US"
      const dateStyle = options?.hash?.dateStyle || "medium"
      const date = new Date(value)

      if (isNaN(date.getTime())) {
        return value ?? ""
      }

      return new Intl.DateTimeFormat(locale, { dateStyle }).format(date)
    } catch {
      return value ?? ""
    }
  })

  Handlebars.registerHelper("formatYear", function (value: any) {
    const date = new Date(value)
    if (isNaN(date.getTime())) {
      return value ?? ""
    }

    return `${date.getFullYear()}`
  })

  Handlebars.registerHelper("formatMoney", function (
    currencyCode: string,
    amount: number,
    options: Handlebars.HelperOptions
  ) {
    try {
      const locale = options?.hash?.locale || "en-US"
      const formatter = new Intl.NumberFormat(locale, {
        style: "currency",
        currency: currencyCode?.toUpperCase?.() || "USD",
      })

      return formatter.format(Number(amount) || 0)
    } catch {
      return `${amount ?? 0} ${currencyCode ?? ""}`.trim()
    }
  })

  // "#182" from 182, "182" or "#182": senders pass the order number in all three shapes.
  Handlebars.registerHelper("orderRef", function (value: any) {
    const v = String(value ?? "").trim().replace(/^#+/, "")
    return v ? `#${v}` : ""
  })

  Handlebars.registerHelper("capitalize", function (value: string) {
    if (typeof value !== "string" || !value.length) {
      return value ?? ""
    }

    return value.charAt(0).toUpperCase() + value.slice(1)
  })

  templateHelpersRegistered = true
}

// Step to fetch and process email template data from database.
// Throws when the template is not found — emails must always use the DB template,
// never fall back to a provider default. The workflow will fail and surface the
// error so the admin can fix the template and retry.
export const fetchEmailTemplateStep = createStep(
  { name: "fetch-email-template", store: true },
  async (input: { templateKey: string; data?: Record<string, any>; locale?: string }, { container }) => {
    const emailTemplatesService: EmailTemplatesService = container.resolve(EMAIL_TEMPLATES_MODULE)
    const template = await emailTemplatesService.getTemplateByKey(input.templateKey, input.locale)

    // #343: on a dedicated store, every email renders with the shop's own
    // name, logo, address and colours (`{{store.*}}`), and replies reach the shop.
    const storeContext = await storeEmailSendContext(container)
    const data = input.data ?? (storeContext ? {} : undefined)

    // Process the template with Handlebars if data is provided
    let processedHtmlContent = template.html_content
    let processedSubject = template.subject

    if (data) {
      try {
        registerEmailTemplateHelpers()
        // Filter out internal template fields from variable processing
        const filteredData = Object.keys(data)
          .filter(key => !key.startsWith('_template_'))
          .reduce((obj, key) => {
            obj[key] = data[key]
            return obj
          }, {} as Record<string, any>)

        if (storeContext && !filteredData.store) {
          filteredData.store = storeContext.store
        }

        // Inject locale into template data so helpers and templates can use it
        if (input.locale && !filteredData.locale) {
          filteredData.locale = input.locale
        }

        const htmlTemplate = Handlebars.compile(template.html_content)
        processedHtmlContent = htmlTemplate(filteredData)

        const subjectTemplate = Handlebars.compile(template.subject)
        processedSubject = subjectTemplate(filteredData)
      } catch (error) {
        console.error("[fetch-email-template] Handlebars rendering failed:", error)
        // Keep original template content if processing fails
      }
    }

    const processedTemplateData = {
      subject: processedSubject,
      html_content: processedHtmlContent,
      from: template.from,
      ...(storeContext?.reply_to ? { reply_to: storeContext.reply_to } : {}),
      processed: true,
    } as ProcessedEmailTemplateData

    console.log(`[fetch-email-template] Processed template "${input.templateKey}" successfully`)
    return new StepResponse(processedTemplateData)
  }
)
