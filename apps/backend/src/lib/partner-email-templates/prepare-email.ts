import type { ProcessedEmailTemplateData } from "../../workflows/email/types"
import { storeEmailSendContext } from "../store-email-templates/send-context"
import { partnerEmailBranding } from "../store-email-templates/branding"
import { resolveEmailPartnerId } from "./resolve"
import { pickEmailWording, renderWithFallback } from "./wording"

/**
 * Renders one email for sending: THE one path every templated email takes
 * (`fetchEmailTemplateStep`, and the few senders that render themselves).
 *
 * - Shared JYT: an email from a partner's shop (order → sales channel →
 *   partner, or a sender's `_sender_partner_id`) uses that partner's own
 *   wording when they have one, with their shop's `{{store.*}}`, and goes
 *   from their own sender when they set one under Providers.
 * - A store instance: the instance's own rows and `{{store.*}}`, as before.
 * - A wording that fails to render falls back to the default and is logged.
 */
export async function prepareEmail(
  container: any,
  input: { templateKey: string; data?: Record<string, any>; locale?: string }
): Promise<ProcessedEmailTemplateData> {
    // 🔒 THE one place a buyer email learns whose shop it is from.
    const partnerId = await resolveEmailPartnerId(container, input.templateKey, input.data)
    const wording = await pickEmailWording(container, input.templateKey, { partnerId, locale: input.locale })
    const template = wording.template
    const ownWording = wording.partnerOwn

    // #343: on a dedicated store, every email renders with the shop's own
    // name, logo, address and colours (`{{store.*}}`), and replies reach the shop.
    const storeContext = await storeEmailSendContext(container)
    // A shared partner's own wording renders with THEIR shop's details.
    const partnerStore =
      ownWording && partnerId && !storeContext
        ? await partnerEmailBranding(container, partnerId).catch(() => null)
        : null
    const data = input.data ?? (storeContext || partnerStore ? {} : undefined)

    // Process the template with Handlebars if data is provided
    let processedHtmlContent = template.html_content
    let processedSubject = template.subject

    if (data) {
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
      if (partnerStore && !filteredData.store) {
        filteredData.store = partnerStore
      }

      // Inject locale into template data so helpers and templates can use it
      if (input.locale && !filteredData.locale) {
        filteredData.locale = input.locale
      }

      const out = renderWithFallback(wording, filteredData)
      if (out) {
        processedHtmlContent = out.html_content
        processedSubject = out.subject
      }
      // else: keep the raw template, as before
    }

    const processedTemplateData = {
      subject: processedSubject,
      html_content: processedHtmlContent,
      from: template.from,
      ...(storeContext?.reply_to ? { reply_to: storeContext.reply_to } : {}),
      ...(partnerStore?.support_email ? { reply_to: partnerStore.support_email } : {}),
      // Lets the send use the partner's own sender (Settings → Providers).
      ...(partnerId ? { sender_partner_id: partnerId } : {}),
      processed: true,
    } as ProcessedEmailTemplateData

    return processedTemplateData
}
