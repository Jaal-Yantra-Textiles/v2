import { MedusaError, Modules } from "@medusajs/framework/utils"

import { EMAIL_TEMPLATES_MODULE } from "../../modules/email_templates"
import { isStoreInstance } from "../instance-profile"
import { storeEmailBranding, partnerEmailBranding } from "../store-email-templates/branding"
import {
  STORE_EMAIL_TEMPLATES_SOURCE,
  storeTemplateHash,
  storeTemplateRow,
} from "../store-email-templates/index"
import { PARTNER_EMAILS, partnerEmailEntry, sampleEmailData } from "./catalogue"
import { EMAIL_HELPERS, validatePartnerEmail, variableRoots } from "./validate"
import { renderEmailWording } from "./wording"

/**
 * Settings → Emails (founder 2026-12-28): a partner words the
 * emails their shop sends, on shared JYT and on their dedicated store alike.
 *
 * - Shared JYT: the partner's own wording is a row with `partner_id` set. No
 *   row = JYT's wording. Reset deletes their row. Nobody else's send reads it.
 * - A store instance: the instance's own rows (partner_id null) ARE the shop's
 *   emails. "Customised" = the text no longer matches the fingerprint stamped
 *   at install. Reset writes the shipped wording back (also bringing back an
 *   email the shop had deleted).
 *
 * Only the keys in `PARTNER_EMAILS` (the shop's own set). Anything else is a
 * 404, so the API never says whether a JYT-internal email exists.
 */

export type EmailStatus = "default" | "customised" | "off"

export type PartnerEmailSummary = {
  template_key: string
  name: string
  description: string
  audience: "buyer" | "shop_owner"
  status: EmailStatus
  updated_at: string | null
}

export type PartnerEmailDetail = PartnerEmailSummary & {
  subject: string
  html_content: string
  default_subject: string
  default_html_content: string
  /** What `{{…}}` this email may use (besides `{{store.*}}`). */
  variables: string[]
}

const LOCALE = "en"

function notFound(): never {
  throw new MedusaError(MedusaError.Types.NOT_FOUND, "Email not found")
}

/** 🔒 THE scoping guard: only the shop's own set, on the right box. */
export function assertPartnerEmailAccess(partnerId: string, key: string) {
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  if (!partnerEmailEntry(key)) notFound()
  if (isStoreInstance()) {
    const owner = String(process.env.JYT_LINK_PARTNER_ID ?? "").trim()
    if (owner && owner !== partnerId) notFound()
  }
}

const svc = (container: any): any => container.resolve(EMAIL_TEMPLATES_MODULE)

/** Shared JYT: the partner's own row for a key, or null. */
async function partnerRow(container: any, partnerId: string, key: string) {
  const rows = await svc(container).listEmailTemplates(
    { partner_id: partnerId, template_key: key, locale: LOCALE },
    { take: 1, order: { updated_at: "DESC" } }
  )
  return rows?.[0] ?? null
}

/** The instance's own live row for a key (the active one first), or null. */
async function instanceRow(container: any, key: string) {
  const rows: any[] = await svc(container).listEmailTemplates(
    { partner_id: null, template_key: key, locale: LOCALE },
    { take: 10 }
  )
  return rows.find((r) => r.is_active) ?? rows[0] ?? null
}

/** JYT's own wording for a key on shared JYT, else the shipped store wording. */
async function defaultWording(container: any, key: string): Promise<{ subject: string; html_content: string; from: string }> {
  const shipped = partnerEmailEntry(key)!.shipped
  if (isStoreInstance()) return { subject: shipped.subject, html_content: shipped.html_content, from: "" }
  const jyt = await svc(container).getTemplateByKey(key, LOCALE).catch(() => null)
  return jyt
    ? { subject: jyt.subject, html_content: jyt.html_content, from: jyt.from ?? "" }
    : { subject: shipped.subject, html_content: shipped.html_content, from: "" }
}

/** Every variable the email's default wordings use (shared JYT's and the shop set's). */
function variablesFor(key: string, def: { subject: string; html_content: string }): {
  allowedFrom: { subject: string; html_content: string }
} {
  const shipped = partnerEmailEntry(key)!.shipped
  // Both defaults are rendered with the same send data, so either's names work.
  return {
    allowedFrom: {
      subject: `${def.subject}\n${shipped.subject}`,
      html_content: `${def.html_content}\n${shipped.html_content}`,
    },
  }
}

function instanceStatus(row: any | null): EmailStatus {
  if (!row || !row.is_active) return "off"
  const meta = row.metadata ?? {}
  if (meta.source !== STORE_EMAIL_TEMPLATES_SOURCE) return "customised"
  return meta.content_hash && storeTemplateHash(row) === meta.content_hash ? "default" : "customised"
}

const iso = (d: any): string | null => (d ? new Date(d).toISOString() : null)

export async function listPartnerEmails(container: any, partnerId: string): Promise<PartnerEmailSummary[]> {
  const keys = PARTNER_EMAILS.map((e) => e.template_key)
  const rows: any[] = await svc(container).listEmailTemplates(
    isStoreInstance()
      ? { partner_id: null, template_key: keys, locale: LOCALE }
      : { partner_id: partnerId, template_key: keys, locale: LOCALE },
    { take: null }
  )
  const byKey = new Map<string, any>()
  for (const r of rows) {
    const seen = byKey.get(r.template_key)
    if (!seen || (!seen.is_active && r.is_active)) byKey.set(r.template_key, r)
  }
  return PARTNER_EMAILS.map((e) => {
    const row = byKey.get(e.template_key) ?? null
    const status: EmailStatus = isStoreInstance() ? instanceStatus(row) : row ? "customised" : "default"
    return {
      template_key: e.template_key,
      name: e.name,
      description: e.description,
      audience: e.audience,
      status,
      updated_at: status === "customised" ? iso(row?.updated_at) : null,
    }
  })
}

export async function getPartnerEmail(container: any, partnerId: string, key: string): Promise<PartnerEmailDetail> {
  assertPartnerEmailAccess(partnerId, key)
  const entry = partnerEmailEntry(key)!
  const def = await defaultWording(container, key)
  const row = isStoreInstance() ? await instanceRow(container, key) : await partnerRow(container, partnerId, key)
  const status: EmailStatus = isStoreInstance() ? instanceStatus(row) : row ? "customised" : "default"
  const current = row ?? def
  const vars = new Set<string>()
  const { allowedFrom } = variablesFor(key, def)
  for (const t of [allowedFrom.subject, allowedFrom.html_content]) {
    try {
      for (const v of variableRoots(t)) vars.add(v)
    } catch {
      // a default that does not parse adds nothing
    }
  }
  return {
    template_key: key,
    name: entry.name,
    description: entry.description,
    audience: entry.audience,
    status,
    updated_at: status === "customised" ? iso(row?.updated_at) : null,
    subject: current.subject,
    html_content: current.html_content,
    default_subject: def.subject,
    default_html_content: def.html_content,
    variables: [...vars].filter((v) => !EMAIL_HELPERS.has(v) && !v.startsWith("@") && v !== "this" && v !== "store").sort(),
  }
}

function assertValid(key: string, def: { subject: string; html_content: string }, input: { subject: string; html_content: string }) {
  const check = validatePartnerEmail(input, variablesFor(key, def).allowedFrom)
  if (!check.ok) throw new MedusaError(MedusaError.Types.INVALID_DATA, check.errors.join(" "))
}

export async function savePartnerEmail(
  container: any,
  partnerId: string,
  key: string,
  input: { subject: string; html_content: string }
): Promise<PartnerEmailDetail> {
  assertPartnerEmailAccess(partnerId, key)
  const def = await defaultWording(container, key)
  const subject = String(input.subject ?? "").trim()
  const html_content = String(input.html_content ?? "")
  assertValid(key, def, { subject, html_content })
  // Must also render with sample data, or the save is refused now rather
  // than failing (and falling back) at send time.
  try {
    renderEmailWording({ subject, html_content }, { ...sampleEmailData(), store: {} })
  } catch (e: any) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `This email doesn't work yet: ${String(e?.message ?? e).split("\n")[0]}`)
  }

  const entry = partnerEmailEntry(key)!
  if (isStoreInstance()) {
    const row = await instanceRow(container, key)
    if (row) {
      await svc(container).updateEmailTemplates({ id: row.id, subject, html_content, is_active: true })
    } else {
      // Deleted or never installed: write the shop's set row with their text
      // (metadata stamps the shipped fingerprint, so it reads as customised).
      await svc(container).createEmailTemplates({ ...storeTemplateRow(entry.shipped), subject, html_content })
    }
  } else {
    const row = await partnerRow(container, partnerId, key)
    if (row) {
      await svc(container).updateEmailTemplates({ id: row.id, subject, html_content, is_active: true })
    } else {
      await svc(container).createEmailTemplates({
        name: entry.name,
        description: entry.description,
        template_key: key,
        template_type: entry.shipped.template_type,
        locale: LOCALE,
        subject,
        html_content,
        // Sends keep the From JYT's row uses (the Providers sender overrides it).
        from: def.from || "no-reply@jyt.com",
        is_active: true,
        partner_id: partnerId,
        metadata: { source: "partner-email-templates", audience: entry.audience },
      })
    }
  }
  return getPartnerEmail(container, partnerId, key)
}

export async function resetPartnerEmail(container: any, partnerId: string, key: string): Promise<PartnerEmailDetail> {
  assertPartnerEmailAccess(partnerId, key)
  const entry = partnerEmailEntry(key)!
  if (isStoreInstance()) {
    const row = await instanceRow(container, key)
    const { is_active: _active, ...fresh } = storeTemplateRow(entry.shipped)
    if (row) {
      await svc(container).updateEmailTemplates({ id: row.id, ...fresh, is_active: true })
    } else {
      await svc(container).createEmailTemplates(storeTemplateRow(entry.shipped))
    }
  } else {
    const rows: any[] = await svc(container).listEmailTemplates(
      { partner_id: partnerId, template_key: key },
      { take: null, select: ["id"] }
    )
    if (rows.length) await svc(container).softDeleteEmailTemplates(rows.map((r) => r.id))
  }
  return getPartnerEmail(container, partnerId, key)
}

async function brandingFor(container: any, partnerId: string) {
  return isStoreInstance()
    ? await storeEmailBranding(container).catch(() => null)
    : await partnerEmailBranding(container, partnerId).catch(() => null)
}

/** Render with sample data. Unsaved text (when given) is validated first. */
export async function previewPartnerEmail(
  container: any,
  partnerId: string,
  key: string,
  draft?: { subject?: string; html_content?: string }
): Promise<{ subject: string; html: string }> {
  assertPartnerEmailAccess(partnerId, key)
  const current = await getPartnerEmail(container, partnerId, key)
  const wording = {
    subject: draft?.subject ?? current.subject,
    html_content: draft?.html_content ?? current.html_content,
  }
  if (draft && (draft.subject !== undefined || draft.html_content !== undefined)) {
    assertValid(key, { subject: current.default_subject, html_content: current.default_html_content }, wording)
  }
  const store = await brandingFor(container, partnerId)
  try {
    const out = renderEmailWording(wording, { ...sampleEmailData(), store: store ?? {} })
    return { subject: out.subject, html: out.html_content }
  } catch (e: any) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `This email doesn't work yet: ${String(e?.message ?? e).split("\n")[0]}`)
  }
}

/**
 * The signed-in admin's own address, and only if it is one of this partner's
 * admins. A test send never goes anywhere else.
 */
export async function partnerAdminEmail(container: any, partner: any, authIdentityId: string | undefined): Promise<string> {
  if (!authIdentityId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Missing auth identity")
  const auth: any = container.resolve(Modules.AUTH)
  const identities = await auth.listProviderIdentities({ auth_identity_id: authIdentityId })
  const email = String((identities ?? []).find((pi: any) => pi.provider === "emailpass")?.entity_id ?? "").trim().toLowerCase()
  const admin = (partner?.admins ?? []).find((a: any) => String(a?.email ?? "").toLowerCase() === email)
  if (!email || !admin) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A test goes to your own sign-in email, and we couldn't find it.")
  }
  return admin.email
}

export async function sendPartnerTestEmail(
  container: any,
  partnerId: string,
  key: string,
  to: string,
  draft?: { subject?: string; html_content?: string }
): Promise<{ sent: true; to: string }> {
  const preview = await previewPartnerEmail(container, partnerId, key, draft)
  const notifications: any = container.resolve(Modules.NOTIFICATION)
  const def = await defaultWording(container, key)
  await notifications.createNotifications({
    to,
    channel: "email",
    template: key,
    data: {
      _template_subject: `[Test] ${preview.subject}`,
      _template_html_content: preview.html,
      _template_from: def.from || "",
      _template_processed: true,
      // Goes the way the partner's real emails go (their own sender if set).
      ...(isStoreInstance() ? {} : { _sender_partner_id: partnerId }),
    },
  })
  return { sent: true, to }
}
