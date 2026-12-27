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
})

export default EmailTemplate
