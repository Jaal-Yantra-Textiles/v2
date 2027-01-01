/**
 * A partner's REPLY to the order email we sent them (lib/partner-order-link.ts)
 * is saved on that order, for our team to read. Built so it works with no
 * staff step and no AI step.
 *
 * - Where the reply goes: the order email's Reply-To is the mailbox our inbox
 *   sync already reads (`INBOUND_ORDERS_EMAIL`). Before this it was the
 *   general hello@ address, which no code reads, so a reply reached a person's
 *   inbox and never the order.
 * - When: the moment the email is stored (a subscriber on the inbound email's
 *   `created` event calls `savePartnerOrderReply`). The visual flow "Inbound
 *   Order Updates" reaches the same function through its workflow, so both
 *   doors save ONE row.
 * - Which order, in this order: the address it was sent to when that carries
 *   our order number (`…+ab12cd@…`), then our subject line, then the private
 *   link quoted in the text (its hash is exact). A number that fits no order,
 *   or two orders, saves nothing.
 * - Once: the row carries the email's Message-ID, and the database has a
 *   unique index on it for reply rows. The same email delivered twice, or
 *   stored from two folders, is one row.
 * - It changes NOTHING on the order: no status, no stock, no money. It is a
 *   note and a bell for a person.
 * - The sender is never trusted. A From address is typed by whoever sends the
 *   mail. A reply from an address that is not one of the partner's is still
 *   shown, and marked.
 * - Attachments: only their names (read when the email is stored). Nothing
 *   stores inbound files today, so the files stay in the mailbox.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { INBOUND_EMAIL_MODULE } from "../modules/inbound_emails"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { hashPartnerOrderToken } from "./partner-order-link"

export const PARTNER_EMAIL_REPLY_KIND = "partner_email_reply"
/** `action_type` of an inbound email that became a timeline row. */
export const LOGGED_ON_ORDER_ACTION = "log_inventory_order_update"

const REPLY_TEXT_MAX = 4000
const ATTACHMENT_NAMES_MAX = 20

/** PURE. "Asha Test <Asha@Example.com>" → "asha@example.com". Null when there is no address in it. */
export function bareAddress(raw: unknown): string | null {
  const s = String(raw ?? "")
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(s) || /([^\s<>"',;]+@[^\s<>"',;]+)/.exec(s)
  return m ? m[1].trim().toLowerCase() : null
}

export type ReplyEmail = {
  subject?: string | null
  to_addresses?: unknown
  text_body?: string | null
  html_body?: string | null
}

export type ReplyClues = {
  /** Our order number in the address the reply was sent to. */
  ref_in_address: string | null
  /** Our order number in the subject. */
  ref_in_subject: string | null
  /** sha256 of every private link quoted in the text. */
  token_hashes: string[]
}

/** PURE. Everything in an inbound email that says which of our orders it answers. */
export function partnerReplyClues(email: ReplyEmail): ReplyClues {
  let refInAddress: string | null = null
  const to = Array.isArray(email.to_addresses) ? email.to_addresses : email.to_addresses ? [email.to_addresses] : []
  for (const address of to) {
    const m = /\+([A-Za-z0-9]{6})@/.exec(String(address ?? ""))
    if (m) {
      refInAddress = m[1].toUpperCase()
      break
    }
  }
  const inSubject = /New order from Jaal Yantra Textiles:\s*([A-Za-z0-9]{6})(?![A-Za-z0-9])/i.exec(String(email.subject ?? ""))
  const hashes = new Set<string>()
  const body = `${email.text_body ?? ""}\n${email.html_body ?? ""}`
  // A token is 32 random bytes in base64url: 43 characters.
  for (const m of body.matchAll(/\/order-link\/([A-Za-z0-9_-]{43})(?![A-Za-z0-9_-])/g)) {
    hashes.add(hashPartnerOrderToken(m[1]))
    if (hashes.size >= 5) break
  }
  return { ref_in_address: refInAddress, ref_in_subject: inSubject ? inSubject[1].toUpperCase() : null, token_hashes: [...hashes] }
}

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" }

/** PURE. An HTML email as plain lines. Quoted history (`<blockquote>`, Gmail's quote block) is dropped here. */
export function htmlToPlainText(html: string): string {
  return String(html ?? "")
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<blockquote[\s\S]*$/i, "")
    .replace(/<div[^>]+class="[^"]*gmail_quote[\s\S]*$/i, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e] ?? e)
}

/** Where the part a mail program quotes begins. */
const QUOTE_STARTS: RegExp[] = [
  /^\s*>/, // quoted lines
  /^\s*On .+wrote:\s*$/i, // Gmail, Apple Mail
  /^\s*On .+\s*$/i, // "On … <a@b>" and "wrote:" on the next line (checked with it below)
  /^\s*-{2,}\s*Original Message\s*-{2,}\s*$/i, // Outlook
  /^\s*-{2,}\s*Forwarded message\s*-{2,}\s*$/i,
  /^\s*_{10,}\s*$/, // Outlook's rule
  /^\s*From:\s.+$/i, // Outlook's header block (checked with "Sent:"/"To:" below)
  /^\s*We would like to order these from you:/i, // our own email, quoted without a mark
]

/**
 * PURE. What the partner wrote, without the history their mail program quoted
 * under it. Careful in one direction only: a line is cut when it LOOKS like
 * the start of quoted history, so a reply that is nothing but history comes
 * back empty, and the row then says so.
 */
export function trimQuotedReply(text: string): string {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n")
  let cut = lines.length
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const next = lines[i + 1] ?? ""
    const is =
      QUOTE_STARTS[0].test(line) ||
      QUOTE_STARTS[1].test(line) ||
      (QUOTE_STARTS[2].test(line) && /wrote:\s*$/i.test(next)) ||
      QUOTE_STARTS[3].test(line) ||
      QUOTE_STARTS[4].test(line) ||
      QUOTE_STARTS[5].test(line) ||
      (QUOTE_STARTS[6].test(line) && /^\s*(Sent|Date|To|Subject):\s/i.test(next)) ||
      QUOTE_STARTS[7].test(line)
    if (is) {
      cut = i
      break
    }
  }
  let kept = lines.slice(0, cut)
  // Our own greeting, when the email was quoted with no mark at all.
  if (cut < lines.length && QUOTE_STARTS[7].test(lines[cut])) {
    while (kept.length && !kept[kept.length - 1].trim()) kept.pop()
    if (kept.length && /^\s*Hello\b.*,\s*$/i.test(kept[kept.length - 1])) kept.pop()
  }
  kept = kept.map((l) => l.replace(/[ \t]+$/g, ""))
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, REPLY_TEXT_MAX)
}

/** PURE. The partner's own words in an inbound email. */
export function replyTextOf(email: ReplyEmail): string {
  const plain = String(email.text_body ?? "").trim() ? String(email.text_body) : htmlToPlainText(String(email.html_body ?? ""))
  return trimQuotedReply(plain)
}

/** PURE. The names of the files that came with an inbound email, as the sync stored them. */
export function attachmentNamesOf(email: { metadata?: Record<string, any> | null }): string[] {
  const raw = email.metadata?.attachment_names
  return (Array.isArray(raw) ? raw : [])
    .map((n) => String(n ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, ATTACHMENT_NAMES_MAX)
}

const one = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim()

/** PURE. The one line of the timeline row. */
export function replySummary(input: { sender: string | null; sender_known: boolean; text: string; attachments: string[] }): string {
  const words = one(input.text) || (input.attachments.length ? "(no text, only files)" : "(no text)")
  const files = input.attachments.length ? ` [${input.attachments.length} file${input.attachments.length === 1 ? "" : "s"}: ${input.attachments.join(", ")}]` : ""
  const head = input.sender_known
    ? "The partner replied by email"
    : `Reply by email from an address not on the partner's account (${input.sender || "no address"})`
  return `${head}: ${words}${files}`.slice(0, 500)
}

/** PURE. The id a reply is saved once under: the email's own Message-ID, else the stored row. */
export function replyMessageKey(email: { id: string; message_id?: string | null }): string {
  const id = one(email.message_id).replace(/^<|>$/g, "").toLowerCase()
  return id ? `mid:${id}`.slice(0, 500) : `row:${email.id}`
}

export type SavePartnerReplyResult =
  | { outcome: "saved"; inventory_order_id: string; activity_id: string; sender_known: boolean }
  | { outcome: "already_saved"; inventory_order_id: string | null }
  /** Nothing in the email says it answers one of our order emails. */
  | { outcome: "not_a_reply" }
  | { outcome: "no_order"; order_ref: string | null }
  | { outcome: "several_orders"; order_ref: string; inventory_order_ids: string[] }

const isUniqueViolation = (e: any) =>
  e?.code === "23505" || /unique|duplicate|already exists/i.test(String(e?.message ?? ""))

/** The link rows a set of clues points at: the address first, then the subject, then a quoted link. */
async function linksFor(orders: any, clues: ReplyClues): Promise<{ links: any[]; ref: string | null; several?: string[] }> {
  let several: { ref: string; ids: string[] } | null = null
  for (const ref of [clues.ref_in_address, clues.ref_in_subject]) {
    if (!ref) continue
    const links: any[] = await orders.listPartnerOrderLinks({ order_ref: ref }, { take: null })
    const ids = Array.from(new Set(links.map((l) => l.inventory_order_id)))
    if (ids.length === 1) return { links, ref }
    if (ids.length > 1 && !several) several = { ref, ids }
  }
  if (clues.token_hashes.length) {
    const links: any[] = await orders.listPartnerOrderLinks({ token_hash: clues.token_hashes }, { take: null })
    const ids = Array.from(new Set(links.map((l) => l.inventory_order_id)))
    if (ids.length === 1) return { links, ref: links[0].order_ref ?? null }
  }
  if (several) return { links: [], ref: several.ref, several: several.ids }
  return { links: [], ref: clues.ref_in_address || clues.ref_in_subject }
}

/** Every address that is the partner's: where the order email went, and the logins of the partner. */
async function partnerAddresses(container: any, links: any[]): Promise<Set<string>> {
  const known = new Set<string>()
  for (const l of links) for (const a of Array.isArray(l.emailed_to) ? l.emailed_to : []) {
    const bare = bareAddress(a)
    if (bare) known.add(bare)
  }
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "partners",
      fields: ["id", "admins.email"],
      filters: { id: Array.from(new Set(links.map((l) => l.partner_id).filter(Boolean))) },
    })
    for (const p of data ?? []) for (const a of p?.admins ?? []) {
      const bare = bareAddress(a?.email)
      if (bare) known.add(bare)
    }
  } catch {
    // The addresses the email went to are enough to go on.
  }
  return known
}

/**
 * Save one stored inbound email on the order it answers, if it answers one.
 * Safe to call any number of times, from any door, for the same email.
 */
export async function savePartnerOrderReply(container: any, inboundEmailId: string): Promise<SavePartnerReplyResult> {
  const emails: any = container.resolve(INBOUND_EMAIL_MODULE)
  const orders: any = container.resolve(ORDER_INVENTORY_MODULE)
  const email = await emails.retrieveInboundEmail(inboundEmailId).catch(() => null)
  if (!email) return { outcome: "not_a_reply" }
  if (email.action_type === LOGGED_ON_ORDER_ACTION) {
    return { outcome: "already_saved", inventory_order_id: email.action_result?.inventory_order_id ?? null }
  }

  const clues = partnerReplyClues(email)
  if (!clues.ref_in_address && !clues.ref_in_subject && !clues.token_hashes.length) return { outcome: "not_a_reply" }

  const found = await linksFor(orders, clues)
  if (!found.links.length) {
    if (found.several) {
      await emails.updateInboundEmails({ id: email.id, error_message: `Reply to an order email: ${found.several.length} orders carry the number ${found.ref}. Not saved on any of them.` })
      return { outcome: "several_orders", order_ref: found.ref as string, inventory_order_ids: found.several }
    }
    await emails.updateInboundEmails({ id: email.id, error_message: `Reply to an order email: no order carries the number ${found.ref ?? "in it"}.` })
    return { outcome: "no_order", order_ref: found.ref }
  }

  const orderId: string = found.links[0].inventory_order_id
  const sender = bareAddress(email.from_address)
  const senderKnown = !!sender && (await partnerAddresses(container, found.links)).has(sender)
  const text = replyTextOf(email)
  const attachments = attachmentNamesOf(email)
  const key = replyMessageKey(email)

  const markDone = (activityId: string | null, duplicate: boolean) =>
    emails.updateInboundEmails({
      id: email.id,
      status: "processed",
      action_type: LOGGED_ON_ORDER_ACTION,
      action_result: { inventory_order_id: orderId, activity_id: activityId, ...(duplicate ? { duplicate_delivery: true } : {}) },
      error_message: null,
    })

  let activity: any
  try {
    activity = await orders.createInventoryOrderActivities({
      inventory_order_id: orderId,
      activity_type: "system",
      kind: PARTNER_EMAIL_REPLY_KIND,
      // A From address proves nothing: only a known one is shown as the partner.
      actor_type: senderKnown ? "partner" : "system",
      partner_id: senderKnown ? found.links[0].partner_id ?? null : null,
      channel: "email",
      // The once-only key (unique index for reply rows).
      message_id: key,
      recipient: null,
      summary: replySummary({ sender, sender_known: senderKnown, text, attachments }),
      payload: {
        inbound_email_id: email.id,
        from: sender ?? (one(email.from_address).slice(0, 200) || null),
        sender_known: senderKnown,
        subject: one(email.subject).slice(0, 300) || null,
        order_ref: found.ref,
        text,
        attachments,
      },
      occurred_at: email.received_at ?? new Date(),
    })
  } catch (e: any) {
    if (!isUniqueViolation(e)) throw e
    // The same email, delivered or stored a second time.
    await markDone(null, true).catch(() => undefined)
    return { outcome: "already_saved", inventory_order_id: orderId }
  }

  try {
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    await link.create({
      [INBOUND_EMAIL_MODULE]: { inbound_email_id: email.id },
      [ORDER_INVENTORY_MODULE]: { inventory_orders_id: orderId },
    })
  } catch {
    // The row is saved; the email↔order link is a convenience for the inbox page.
  }
  await markDone(activity.id, false)

  // One bell for the team. Best-effort: the reply is saved either way.
  try {
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    await notifications.createNotifications([
      {
        to: "",
        channel: "feed",
        template: "admin-ui",
        data: {
          title: "A partner replied to an order email",
          description: `Order ${found.ref ?? orderId.slice(-6).toUpperCase()}: ${replySummary({ sender, sender_known: senderKnown, text, attachments })}`.slice(0, 300),
        },
      },
    ])
  } catch {
    // best-effort
  }

  return { outcome: "saved", inventory_order_id: orderId, activity_id: activity.id, sender_known: senderKnown }
}
