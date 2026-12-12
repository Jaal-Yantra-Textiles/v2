import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { INotificationModuleService } from "@medusajs/framework/types"
import * as Handlebars from "handlebars"

import { EMAIL_TEMPLATES_MODULE } from "../modules/email_templates"
import { PARTNER_MODULE } from "../modules/partner"
import { BOT_SUPPRESSED_SEND_ID } from "./bot-recipients"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { EMAIL_SUPPRESSED_SEND_ID } from "./email-suppression-policy"
import { partnerMakesForJyt, termsStatusFor, type TermsKind } from "./seller-terms"

/**
 * #2732 — tell partners, by email, that there are terms for them to read and
 * accept, with a link to Settings → Terms in the partner portal (the same
 * summaries and Accept buttons the portal and apps show).
 *
 * Only partners who still OWE an acceptance are mailed: the seller and maker
 * terms (everyone), and "Making and supplying for JYT" (partners JYT sends
 * work to). Each (document, version) is mailed ONCE per partner, recorded on
 * `metadata.terms_notices`, so re-runs and new versions are safe.
 */

export const TERMS_NOTICE_TEMPLATE_KEY = "partner-terms-update"
export const TERMS_NOTICES_KEY = "terms_notices"

const DOC_LABEL: Record<TermsKind, string> = {
  seller: "Seller and maker terms",
  supply: "Making and supplying for JYT",
}

export type OwedDoc = { kind: TermsKind; version: string; label: string; url: string; first: boolean }

/** PURE — the documents this partner still has to accept. */
export function owedTerms(metadata: any, makesForJyt: boolean): OwedDoc[] {
  const out: OwedDoc[] = []
  for (const [kind, applies] of [["seller", true], ["supply", makesForJyt]] as const) {
    const s = termsStatusFor(kind, metadata, applies)
    if (s.needs_acceptance) {
      out.push({ kind, version: s.current_version, label: DOC_LABEL[kind], url: s.url, first: !s.accepted_version })
    }
  }
  return out
}

export const noticeKey = (d: Pick<OwedDoc, "kind" | "version">) => `${d.kind}@${d.version}`

/** PURE — of the owed documents, those this partner was not yet mailed about. */
export function unnotified(metadata: any, owed: OwedDoc[]): OwedDoc[] {
  const sent = ((metadata as any)?.[TERMS_NOTICES_KEY] || {}) as Record<string, string>
  return owed.filter((d) => !sent[noticeKey(d)])
}

/** PURE — the template variables. */
export function termsNoticeData(
  docs: OwedDoc[],
  partner: { name?: string | null; first_name?: string | null },
  portal: string
) {
  return {
    first_name: partner.first_name || partner.name || "there",
    partner_name: partner.name || "",
    docs: docs.map((d) => ({ label: d.label, url: d.url, is_new: d.first })),
    doc_count: docs.length,
    has_supply: docs.some((d) => d.kind === "supply"),
    /** an UPDATE to the seller terms (not a first acceptance): say what changed */
    seller_updated: docs.some((d) => d.kind === "seller" && !d.first),
    terms_url: `${portal.replace(/\/$/, "")}/settings/terms`,
    current_year: new Date().getFullYear(),
  }
}

/** Built-in copy; an admin email template with the same key overrides it. */
export const TERMS_NOTICE_TEMPLATE = {
  template_key: TERMS_NOTICE_TEMPLATE_KEY,
  name: "Partner — Terms to accept",
  template_type: "partner",
  from: UPDATES_FROM_EMAIL,
  is_active: true,
  locale: "en",
  subject: "Please read and accept our terms for JYT partners",
  variables: {
    first_name: "Partner owner's first name",
    docs: "List of {label, url, is_new}: the terms this partner has to accept",
    has_supply: "True when the supply terms are included",
    terms_url: "Partner portal Settings → Terms",
    current_year: "Year",
  },
  html_content: `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b"><p style="font-size:14px;line-height:1.6;color:#3f3f46">Hi {{first_name}},</p><p style="font-size:14px;line-height:1.6;color:#3f3f46">We have written down how JYT works with partners, so that both sides know where they stand. Please read and accept:</p><ul style="font-size:14px;line-height:1.6;color:#3f3f46">{{#each docs}}<li><a href="{{url}}" style="color:#18181b">{{label}}</a>{{#if is_new}} (new){{else}} (updated){{/if}}</li>{{/each}}</ul>{{#if has_supply}}<p style="font-size:14px;line-height:1.6;color:#3f3f46"><strong>Making and supplying for JYT</strong> covers the work we send you: we check quality when goods arrive, pay within 15 days of the goods reaching us and passing the check, and the designs and materials we give you stay ours.</p>{{/if}}{{#if seller_updated}}<p style="font-size:14px;line-height:1.6;color:#3f3f46"><strong>What changed in the seller terms:</strong> they now say what shipping costs on each plan.</p><ul style="font-size:14px;line-height:1.6;color:#3f3f46"><li>When JYT collects the payment: if you ship through JYT, the courier cost is charged for each parcel. The buyer&#39;s shipping charge goes towards it.</li><li>On your own payment account (the ₹1,000 plan): 5 parcels a month through JYT are included, each up to 1 kg. A heavier parcel, and each one after the fifth, is charged at the courier cost on your monthly bill. Unused parcels do not carry over. This starts with parcels shipped from 1 January 2027.</li></ul>{{/if}}<p style="margin:20px 0"><a href="{{terms_url}}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:13px;padding:10px 16px;border-radius:8px">Read and accept</a></p><p style="font-size:14px;line-height:1.6;color:#3f3f46">You can also accept them in the JYT partner app, which asks the next time you open it. If you have a question about anything in them, just reply to this email.</p><p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · {{current_year}}</p></div>`,
}

/**
 * PURE — the provider really sent it. A suppressed send is recorded as
 * status "success" with a placeholder external id (email-suppression-policy,
 * bot-recipients), which the first run on 2026-12-09 counted as mailed.
 */
export function isRealSend(
  row: { status?: string | null; external_id?: string | null; provider_id?: string | null } | null | undefined
): boolean {
  if (!row || row.status !== "success") return false
  const ext = String(row.external_id || "")
  // Medusa's `local` provider returns no id at all. It carries "email" only in
  // test/dev (prod gives it "feed" alone; email goes to Resend, which always
  // returns an id), so without this every test send read as "suppressed".
  if (!ext) return row.provider_id === "local"
  return ext !== EMAIL_SUPPRESSED_SEND_ID && ext !== BOT_SUPPRESSED_SEND_ID
}

export type TermsNoticeRow = {
  partner_id: string
  partner_name: string | null
  docs: string[]
  to: string[]
  action: "would_send" | "sent" | "skipped" | "error"
  reason?: string
}

/**
 * Preview (`dryRun`) or send the terms email to every partner who owes an
 * acceptance and was not yet mailed for it. Never throws per partner.
 */
export async function notifyPartnersOfTerms(
  container: any,
  opts: { dryRun: boolean; partnerIds?: string[]; includeInactive?: boolean }
): Promise<TermsNoticeRow[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const partnerSvc: any = container.resolve(PARTNER_MODULE)
  const filters: Record<string, unknown> = {}
  if (opts.partnerIds?.length) filters.id = opts.partnerIds
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "status", "metadata", "admins.email", "admins.first_name", "admins.role", "admins.is_active"],
    filters,
  })

  let template: any = TERMS_NOTICE_TEMPLATE
  try {
    const row = await (container.resolve(EMAIL_TEMPLATES_MODULE) as any).getTemplateByKey(TERMS_NOTICE_TEMPLATE_KEY)
    if (row?.html_content && row?.subject) template = row
  } catch {
    // No admin row: the built-in copy is the template.
  }
  const portal = process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com"
  const notifications = container.resolve(Modules.NOTIFICATION) as INotificationModuleService

  const rows: TermsNoticeRow[] = []
  for (const p of partners || []) {
    const base = { partner_id: p.id, partner_name: p.name ?? null, docs: [] as string[], to: [] as string[] }
    try {
      if (!opts.includeInactive && p.status === "inactive") {
        rows.push({ ...base, action: "skipped", reason: "partner inactive" })
        continue
      }
      const owed = owedTerms(p.metadata, await partnerMakesForJyt(container, p.id))
      const todo = unnotified(p.metadata, owed)
      base.docs = todo.map((d) => noticeKey(d))
      if (!owed.length) {
        rows.push({ ...base, action: "skipped", reason: "nothing to accept" })
        continue
      }
      if (!todo.length) {
        rows.push({ ...base, docs: owed.map(noticeKey), action: "skipped", reason: "already mailed" })
        continue
      }
      const admins = (p.admins || []).filter((a: any) => a?.email && a?.is_active !== false)
      admins.sort((a: any, b: any) => (a.role === "owner" ? -1 : 0) - (b.role === "owner" ? -1 : 0))
      base.to = Array.from(new Set(admins.map((a: any) => String(a.email).trim().toLowerCase())))
      if (!base.to.length) {
        rows.push({ ...base, action: "skipped", reason: "no admin email" })
        continue
      }
      if (opts.dryRun) {
        rows.push({ ...base, action: "would_send" })
        continue
      }
      // Mail what is OWED (an earlier-mailed document still owed is repeated
      // so the email is complete); record only the newly mailed ones.
      const data = termsNoticeData(owed, { name: p.name, first_name: admins[0]?.first_name }, portal)
      const subject = Handlebars.compile(template.subject)(data)
      const html = Handlebars.compile(template.html_content)(data)
      const key = todo.map(noticeKey).join("+")
      const delivered: string[] = []
      const suppressed: string[] = []
      for (const email of base.to) {
        const idempotency_key = `terms-notice:${p.id}:${key}:${email}`
        await notifications.createNotifications({
          to: email,
          channel: "email",
          template: TERMS_NOTICE_TEMPLATE_KEY,
          idempotency_key,
          data: {
            ...data,
            _template_subject: subject,
            _template_html_content: html,
            _template_from: template.from || TERMS_NOTICE_TEMPLATE.from,
            _template_processed: true,
          },
        } as any)
        // Read the row back: a suppressed address (bounced before, or a bot)
        // comes back status "success" with a placeholder id and was NOT sent.
        const [row] = await notifications.listNotifications({ idempotency_key } as any, { take: 1 })
        if (isRealSend(row)) delivered.push(email)
        else suppressed.push(email)
      }
      if (!delivered.length) {
        // Nothing left: do not record the notice, so a fixed address can be
        // mailed by a later run.
        rows.push({ ...base, action: "skipped", reason: `suppressed: ${suppressed.join(", ")}` })
        continue
      }
      const now = new Date().toISOString()
      const fresh = await partnerSvc.retrievePartner(p.id, { select: ["id", "metadata"] })
      const meta = { ...((fresh?.metadata as any) || {}) }
      meta[TERMS_NOTICES_KEY] = {
        ...(meta[TERMS_NOTICES_KEY] || {}),
        ...Object.fromEntries(todo.map((d) => [noticeKey(d), now])),
      }
      await partnerSvc.updatePartners({ id: p.id, metadata: meta })
      rows.push({
        ...base,
        to: delivered,
        action: "sent",
        ...(suppressed.length ? { reason: `not sent to suppressed: ${suppressed.join(", ")}` } : {}),
      })
    } catch (e: any) {
      rows.push({ ...base, action: "error", reason: e?.message || String(e) })
    }
  }
  return rows
}
