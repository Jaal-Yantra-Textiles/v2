import * as Handlebars from "handlebars"

/**
 * PURE — checks a partner's own wording for one email before it is saved.
 *
 * - No scripts, frames, embedded objects, `on…=` handlers or `javascript:`
 *   links. Refused, not stripped: a silently changed email is worse than a
 *   clear message.
 * - The text must be valid Handlebars.
 * - Every variable must be one the email can fill. The allowed names are the
 *   ones the default wording of that same email uses, plus `store.*` and the
 *   template helpers. A typo like `{{oder_total}}` would otherwise send blank.
 */

export const EMAIL_HELPERS = new Set([
  // ours (registerEmailTemplateHelpers)
  "formatDate",
  "formatYear",
  "formatMoney",
  "orderRef",
  "capitalize",
  // Handlebars built-ins
  "if",
  "unless",
  "each",
  "with",
  "lookup",
  "log",
  "else",
])

const LIMITS = { subject: 300, html_content: 100_000 }

const DANGEROUS: Array<{ re: RegExp; message: string }> = [
  { re: /<\s*script\b/i, message: "Scripts aren't allowed in an email." },
  { re: /<\s*(iframe|object|embed|frame|frameset|applet)\b/i, message: "Frames and embedded objects aren't allowed in an email." },
  { re: /<\s*(form|input|button|textarea|select)\b/i, message: "Forms aren't allowed in an email." },
  { re: /\son[a-z]+\s*=/i, message: "Event handlers (onclick=… and the like) aren't allowed in an email." },
  { re: /(href|src)\s*=\s*["']?\s*(javascript|vbscript|data):/i, message: "Links must start with https:// or mailto:." },
  { re: /<\s*(meta|base|link)\b/i, message: "Meta, base and link tags aren't allowed in an email." },
]

/** Every variable root a template refers to: `order.total` → `order`, `../x` → `x`. */
export function variableRoots(source: string): Set<string> {
  const roots = new Set<string>()
  const ast = Handlebars.parse(source)
  const visit = (node: any) => {
    if (!node || typeof node !== "object") return
    if (node.type === "PathExpression") {
      if (node.data) {
        roots.add(`@${node.parts?.[0] ?? ""}`)
      } else if (node.original === "this" || node.original === ".") {
        roots.add("this")
      } else if (Array.isArray(node.parts) && node.parts.length) {
        roots.add(String(node.parts[0]))
      }
    }
    for (const key of Object.keys(node)) {
      if (key === "loc") continue
      const v = node[key]
      if (Array.isArray(v)) v.forEach(visit)
      else if (v && typeof v === "object") visit(v)
    }
  }
  visit(ast)
  return roots
}

export type EmailValidation = { ok: true } | { ok: false; errors: string[] }

export function validatePartnerEmail(
  input: { subject: string; html_content: string },
  defaultWording: { subject: string; html_content: string }
): EmailValidation {
  const errors: string[] = []
  const subject = String(input.subject ?? "")
  const html = String(input.html_content ?? "")

  if (!subject.trim()) errors.push("The subject can't be empty.")
  if (!html.trim()) errors.push("The email can't be empty.")
  if (subject.length > LIMITS.subject) errors.push(`The subject is too long (at most ${LIMITS.subject} characters).`)
  if (html.length > LIMITS.html_content) errors.push("The email is too long.")
  if (/[\r\n]/.test(subject)) errors.push("The subject must be one line.")

  for (const d of DANGEROUS) {
    if (d.re.test(html) || d.re.test(subject)) errors.push(d.message)
  }
  // Triple braces print raw HTML from the order data: never from a partner's text.
  if (/\{\{\{/.test(html) || /\{\{\{/.test(subject)) {
    errors.push("Use {{name}}, not {{{name}}}: raw values aren't allowed.")
  }
  if (/\{\{>/.test(html) || /\{\{>/.test(subject)) errors.push("Partials ({{> …}}) aren't allowed.")

  const allowed = new Set<string>(["store", "this", "@index", "@first", "@last", "@key", "@root", "locale"])
  for (const h of EMAIL_HELPERS) allowed.add(h)
  try {
    for (const r of variableRoots(defaultWording.subject ?? "")) allowed.add(r)
    for (const r of variableRoots(defaultWording.html_content ?? "")) allowed.add(r)
  } catch {
    // A default that does not parse adds nothing; the partner's text is still checked.
  }

  const used = new Set<string>()
  for (const [label, text] of [
    ["subject", subject],
    ["email", html],
  ] as const) {
    try {
      for (const r of variableRoots(text)) used.add(r)
    } catch (e: any) {
      const line = String(e?.message ?? "").split("\n")[0]
      errors.push(`The ${label} has a broken {{…}}: ${line}`)
    }
  }
  const unknown = [...used].filter((r) => !allowed.has(r)).sort()
  if (unknown.length) {
    const available = [...allowed]
      .filter((a) => !EMAIL_HELPERS.has(a) && !a.startsWith("@") && a !== "this" && a !== "locale")
      .sort()
    errors.push(
      `${unknown.map((u) => `{{${u}}}`).join(", ")} ${unknown.length === 1 ? "isn't" : "aren't"} available in this email. You can use: ${available
        .map((a) => (a === "store" ? "{{store.name}} and the other store details" : `{{${a}}}`))
        .join(", ")}.`
    )
  }

  return errors.length ? { ok: false, errors } : { ok: true }
}
