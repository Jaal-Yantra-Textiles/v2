import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { MESSAGING_MODULE } from "../../modules/messaging"
import { SOCIAL_PROVIDER_MODULE } from "../../modules/social-provider"
import type SocialProviderService from "../../modules/social-provider/service"
import { TEMPLATE_NAMES } from "../../scripts/whatsapp-templates/partner-run-templates"
import { flattenForTemplate } from "../inventory_orders/lib/order-whatsapp-text"
import { proseLanguageFor } from "./whatsapp-reminder-prose"

/**
 * Send a partner one deterministic WhatsApp message in their own thread, once
 * per (context_type, context_id).
 *
 * Inside the 24-hour window it goes as text; outside it, through the approved
 * prose carrier `jyt_partner_message_v1`, flattened with " · ". No new Meta
 * template, no approval wait.
 *
 * Lifted out of the inventory-order message (#2337) so a design bundle (#2500)
 * sends the same way.
 *
 * Best-effort: callers have already done the work the message is about, so
 * nothing here throws on a missing partner, phone or thread. Those come back as
 * `{ sent: false, reason }`.
 */

export type PartnerTextOutcome =
  | { sent: true; via: "text" | "template" | "interactive" | "image"; conversation_id: string; truncated: boolean }
  | { sent: false; reason: string }

export type PartnerTextLanguage = ReturnType<typeof proseLanguageFor>

/** PURE. One line, single spaces. Meta refuses a variable holding a newline, a tab or four spaces in a row. */
export const templateVariable = (value: string): string => value.replace(/\s+/g, " ").trim()

/** PURE. An approved template's language: what the partner chose, else what is read where their number is from. */
export const templateLanguageFor = (languageCode: string | null, phone: string): "en" | "hi" =>
  languageCode
    ? proseLanguageFor(languageCode) === "english"
      ? "en"
      : "hi"
    : phone.replace(/\D/g, "").startsWith("91")
      ? "hi"
      : "en"

/**
 * PURE. Meta will not send this template now: it is missing or not approved in
 * that language (132001), paused (132015) or disabled (132016).
 */
export const isTemplateUnavailable = (error: unknown): boolean =>
  /"code":\s*(132001|132015|132016)\b/.test(String((error as any)?.message ?? error ?? ""))

const WINDOW_MS = 24 * 60 * 60 * 1000

export async function sendPartnerText(
  container: MedusaContainer,
  input: {
    partner_id: string
    context_type: string
    context_id: string
    /** Builds the message once the partner's name and language are known. */
    compose: (facts: { greet_name: string; language: PartnerTextLanguage }) => string
    /**
     * Reply buttons (max 3, titles ≤ 20 chars). Sent only INSIDE the 24-hour
     * window, as an interactive message with the same text; outside it the
     * approved template goes as before, so the text must still carry the link.
     */
    buttons?: Array<{ id: string; title: string }>
    /**
     * The approved template to use OUTSIDE the 24-hour window instead of the
     * general prose carrier. If Meta has not approved it the send throws; it
     * does not fall back to the carrier.
     */
    template?: {
      name: string
      parameters: (facts: { greet_name: string; template_language: "en" | "hi" }) => string[]
      /** What fills the template's URL button. */
      button?: string
    }
    /**
     * A picture to send with the words: as its caption inside the window, and
     * under `template` (the same words with an image header) outside it. Pass
     * only a link already checked (`usableWhatsAppPhoto`). If the picture send
     * is refused, the words go without it.
     */
    image?: { url: string; template: string }
    /** Send only inside the 24-hour window; outside it nothing goes, no template. */
    only_in_window?: boolean
  }
): Promise<PartnerTextOutcome> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const messaging: any = container.resolve(MESSAGING_MODULE)

  // Once per context. A retried send must not message twice.
  const [prior] = await messaging.listAndCountMessagingMessages(
    { context_type: input.context_type, context_id: input.context_id, direction: "outbound" },
    { take: 1 }
  )
  if (prior?.length) {
    return { sent: false, reason: "already_notified" }
  }

  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "whatsapp_number", "admins.*"],
    filters: { id: input.partner_id },
  })
  const partner = partners?.[0]
  if (!partner) {
    return { sent: false, reason: "partner_not_found" }
  }
  const admins = ((partner.admins ?? []) as any[]).filter(Boolean)
  const primary = admins.find((a) => a.is_active !== false) ?? admins[0] ?? null

  // The partner's own thread: where they already talk to us, and where the
  // admin inbox will show this message.
  const [convs] = await messaging.listAndCountMessagingConversations(
    { partner_id: input.partner_id },
    { take: 20, order: { last_message_at: "DESC" } }
  )
  const conversation = (convs ?? []).find((c: any) => c.status !== "archived") ?? convs?.[0] ?? null
  const phone: string | null =
    conversation?.phone_number || primary?.phone || partner.whatsapp_number || null
  if (!phone) {
    return { sent: false, reason: "no_phone" }
  }
  if (!conversation) {
    // No thread means they have never been connected on WhatsApp; a cold
    // template to a number nobody linked is not ours to send from here.
    return { sent: false, reason: "no_conversation" }
  }

  const languageCode: string | null =
    (conversation.metadata as any)?.language || primary?.preferred_language || null
  const language = proseLanguageFor(languageCode || "hi")

  const greetName = primary?.first_name || partner.name || "Partner"
  const text = input.compose({ greet_name: greetName, language })
  let templateName = input.template?.name ?? TEMPLATE_NAMES.PARTNER_MESSAGE

  const [inbound] = await messaging.listAndCountMessagingMessages(
    { conversation_id: conversation.id, direction: "inbound" },
    { take: 1, order: { created_at: "DESC" } }
  )
  const lastInbound = inbound?.[0]?.created_at ? new Date(inbound[0].created_at).getTime() : 0
  const windowOpen = lastInbound > Date.now() - WINDOW_MS

  if (input.only_in_window && !windowOpen) {
    return { sent: false, reason: "window_closed" }
  }

  // Same sender the partner already talks to, when the thread has pinned one.
  const socialProvider = container.resolve(SOCIAL_PROVIDER_MODULE) as SocialProviderService
  let whatsapp: any = null
  if (conversation.default_sender_platform_id) {
    whatsapp = await socialProvider
      .getWhatsAppForPlatform(container, conversation.default_sender_platform_id)
      .catch(() => null)
  }
  if (!whatsapp) {
    whatsapp = (await socialProvider.getWhatsAppForRecipient(container, phone).catch(() => null))
      ?? socialProvider.getWhatsApp(container)
  }

  let via: "text" | "template" | "interactive" | "image" = "text"
  let content = text
  let truncated = false
  let waMessageId: string | null = null
  // Buttons only for a partner who has opted in on WhatsApp and picked a
  // language: a tap from anyone else lands in the consent prompt instead.
  const optedIn = (conversation.metadata as any)?.consent_given === true && !!(conversation.metadata as any)?.language
  const buttons = optedIn ? (input.buttons ?? []).slice(0, 3) : []
  if (windowOpen && buttons.length) {
    via = "interactive"
    // Meta caps an interactive body at 1024 characters.
    const body = text.length > 1024 ? `${text.slice(0, 1021)}...` : text
    truncated = body !== text
    content = body
    const r: any = await whatsapp.sendInteractiveMessage(phone, {
      type: "button",
      body: { text: body },
      action: { buttons: buttons.map((b) => ({ type: "reply" as const, reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    })
    waMessageId = r?.messages?.[0]?.id ?? null
  } else if (windowOpen) {
    let r: any = null
    if (input.image && text.length <= 1024) {
      r = await whatsapp.sendImageMessage(phone, input.image.url, text).catch(() => null)
      if (r) via = "image"
    }
    r ??= await whatsapp.sendTextMessage(phone, text)
    waMessageId = r?.messages?.[0]?.id ?? null
  } else {
    via = "template"
    const templateLanguage = input.template
      ? templateLanguageFor(languageCode, phone)
      : language === "english" ? "en" : "hi"
    const params = (
      input.template?.parameters({ greet_name: greetName, template_language: templateLanguage }) ?? [text]
    ).map(flattenForTemplate)
    content = input.template ? params.map((f) => f.text).join(" | ") : params[0].text
    truncated = params.some((f) => f.truncated)
    const body = { type: "body", parameters: params.map((f) => ({ type: "text", text: f.text })) }
    const button = input.template?.button
      ? [{ type: "button", sub_type: "url", index: 0, parameters: [{ type: "text", text: input.template.button }] }]
      : []
    let r: any = null
    if (input.image) {
      const header = { type: "header", parameters: [{ type: "image", image: { link: input.image.url } }] }
      r = await whatsapp
        .sendTemplateMessage(phone, input.image.template, templateLanguage, [header, body, ...button])
        .catch(() => null)
      if (r) templateName = input.image.template
    }
    r ??= await whatsapp.sendTemplateMessage(phone, templateName, templateLanguage, [body, ...button])
    waMessageId = r?.messages?.[0]?.id ?? null
  }

  await messaging.createMessagingMessages({
    conversation_id: conversation.id,
    direction: "outbound",
    sender_name: "JYT Bot",
    content: via === "template" ? `[template:${templateName}] ${content}` : content,
    message_type: via === "image" ? "media" : via,
    ...(via === "image" ? { media_url: input.image!.url, media_mime_type: "image/jpeg" } : {}),
    wa_message_id: waMessageId,
    status: "sent",
    context_type: input.context_type,
    context_id: input.context_id,
  })

  return { sent: true, via, conversation_id: conversation.id, truncated }
}
