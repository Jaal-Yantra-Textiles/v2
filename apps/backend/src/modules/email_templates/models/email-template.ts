import { model } from "@medusajs/framework/utils"

const EmailTemplate = model.define("email_template", {
  id: model.id().primaryKey(),
  name: model.text().searchable(),
  description: model.text().nullable(),
  to: model.text().nullable(),
  cc: model.text().nullable(),
  bcc: model.text().nullable(),
  from: model.text().default("no-reply@jyt.com"),
  template_key: model.text(),
  subject: model.text(),
  html_content: model.text(),
  variables: model.json().nullable(),
  is_active: model.boolean().default(true),
  template_type: model.text().default("general"),
  locale: model.text().default("en"),
  // Where the row came from and which version of it (a dedicated store's
  // defaults stamp `{ source: "store-email-templates", version, content_hash }`
  // so a later version can tell an untouched row from one the shop edited).
  metadata: model.json().nullable(),
  // A shared partner's own wording for one of their shop's emails
  // (Settings → Emails, founder 2026-12-28). null = JYT's own row, which every send
  // that does not name this partner uses. Never read by `getTemplateByKey`.
  partner_id: model.text().nullable(),
}).indexes([
  {
    name: "IDX_email_template_partner_key",
    on: ["partner_id", "template_key", "locale"],
    where: "deleted_at IS NULL AND partner_id IS NOT NULL",
  },
])

export default EmailTemplate
