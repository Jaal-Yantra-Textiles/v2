/**
 * PURE — is the HTML of a partner's email safe to send and to preview?
 *
 * The whole document is allowed, because our own default emails are whole
 * documents (doctype, html, head, title, style and the usual harmless `<meta>`
 * tags). What is refused is anything that can run, load, redirect or ask for
 * details: scripts, frames, forms, SVG, `<link>`, `<base>`, a refresh
 * `<meta>`, `on…=` handlers and unsafe addresses. Refused, never stripped: a
 * silently changed email is worse than a clear message.
 *
 * How it stays honest:
 *  - It reads what Handlebars will PRINT, not the raw text: `{{! note }}`
 *    prints nothing, so `<scr{{! x }}ipt>` is seen as `<script>`.
 *  - Every `<x` in the text is read as a tag, comments included. A tag a
 *    browser would see can therefore never hide behind a comment or a quote.
 *  - Addresses are compared after HTML entities, spaces and control characters
 *    are taken out, the way a browser reads them.
 */
import * as Handlebars from "handlebars"

/** Where a `{{value}}` prints, and where a `{{#block}}` starts or ends. */
const VALUE = "\u0001"
const EDGE = "\u0002"
const MARKS = /[\u0001\u0002]/g

export type HtmlProblem = { message: string; line: number | null }

export type FlatText = { text: string; lineAt: (index: number) => number }

/**
 * The template as text: literal HTML kept, `{{value}}` → VALUE, block edges →
 * EDGE, `{{! comment }}` → nothing. Both sides of an if/else are kept. Throws
 * when the Handlebars does not parse. `problems` holds what is refused in the
 * Handlebars itself (raw values, partials, decorators).
 */
export function flattenTemplate(source: string): FlatText & { problems: HtmlProblem[] } {
  const ast: any = Handlebars.parse(source)
  const parts: string[] = []
  const starts: Array<{ at: number; line: number }> = []
  const problems: HtmlProblem[] = []
  let length = 0
  const push = (value: string, line: number) => {
    if (!value) return
    starts.push({ at: length, line })
    parts.push(value)
    length += value.length
  }
  const visit = (program: any) => {
    for (const node of program?.body ?? []) {
      const line = node.loc?.start?.line ?? 1
      switch (node.type) {
        case "ContentStatement":
          push(String(node.original ?? node.value ?? ""), line)
          break
        case "CommentStatement":
          break
        case "MustacheStatement":
          if (node.escaped === false) {
            problems.push({ message: "Use {{name}}, not {{{name}}} or {{&name}}: raw values aren't allowed.", line })
          }
          push(VALUE, line)
          break
        case "BlockStatement":
          push(EDGE, line)
          visit(node.program)
          push(EDGE, line)
          visit(node.inverse)
          push(EDGE, node.loc?.end?.line ?? line)
          break
        case "PartialStatement":
        case "PartialBlockStatement":
          problems.push({ message: "Partials ({{> …}}) aren't allowed.", line })
          push(VALUE, line)
          break
        default:
          problems.push({ message: "This kind of {{…}} isn't allowed in an email.", line })
          push(VALUE, line)
      }
    }
  }
  visit(ast)
  const text = parts.join("")
  const lineAt = (index: number) => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid].at <= index) lo = mid
      else hi = mid - 1
    }
    const seg = starts[lo]
    if (!seg) return 1
    let line = seg.line
    for (let i = text.indexOf("\n", seg.at); i !== -1 && i < index; i = text.indexOf("\n", i + 1)) line++
    return line
  }
  return { text, lineAt, problems }
}

const NAMED: Record<string, string> = {
  colon: ":", tab: "\t", newline: "\n", lpar: "(", rpar: ")", sol: "/", bsol: "\\", commat: "@",
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", period: ".", num: "#", equals: "=", nbsp: "\u00a0",
}
const char = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "")

/** HTML entities as a browser reads them (the `;` may be missing on numbers). */
export function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_m, h) => char(parseInt(h.slice(0, 8), 16)))
    .replace(/&#([0-9]+);?/g, (_m, d) => char(parseInt(d.slice(0, 9), 10)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[String(n).toLowerCase()] ?? m)
}

/** CSS escapes and comments taken out: `\75rl(` → `url(`. */
const decodeCss = (value: string) =>
  value
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_m, h) => char(parseInt(h, 16)))
    .replace(/\\([^\n])/g, "$1")

/** What a browser ignores inside an address: spaces and control characters. */
const squash = (value: string) => value.replace(/[\s\u0000\u0003-\u0020\u00a0\u200b-\u200d\ufeff]/g, "")

const REFUSED_TAGS: Array<{ names: string[]; message: string }> = [
  { names: ["script"], message: "Scripts aren't allowed in an email." },
  {
    names: ["iframe", "object", "embed", "frame", "frameset", "applet", "portal", "param", "audio", "video"],
    message: "Frames and embedded objects aren't allowed in an email.",
  },
  {
    names: ["form", "input", "button", "textarea", "select", "option", "keygen", "isindex"],
    message: "Forms aren't allowed in an email. Use a link styled as a button instead.",
  },
  { names: ["svg", "math", "template", "noscript"], message: "SVG and similar tags aren't allowed in an email. Use a PNG or JPG picture." },
  { names: ["link"], message: "<link> tags aren't allowed in an email. Put the styles in a <style> tag instead." },
  { names: ["base"], message: "<base> tags aren't allowed in an email. Write every link in full." },
]
const REFUSED = new Map(REFUSED_TAGS.flatMap((g) => g.names.map((n) => [n, g.message] as const)))

const SAFE_META_NAMES = new Set([
  "viewport",
  "color-scheme",
  "supported-color-schemes",
  "format-detection",
  "x-apple-disable-message-reformatting",
])
const SAFE_HTTP_EQUIV = new Set(["content-type", "x-ua-compatible"])
const META_MESSAGE =
  "This <meta> tag isn't allowed in an email. Only charset, viewport, color-scheme and format-detection are."

const URL_ATTRIBUTES = new Set([
  "href", "src", "background", "poster", "cite", "longdesc", "lowsrc", "dynsrc", "data", "codebase", "xlink:href", "srcset",
])
const NEVER_ATTRIBUTES = new Set(["srcdoc", "formaction", "action", "ping", "manifest"])
const LINK_MESSAGE = "Links must start with https:// or mailto:, and pictures with https://."
const HANDLER_MESSAGE = "Event handlers (onclick=… and the like) aren't allowed in an email."
const SAFE_SCHEMES = new Set(["http", "https", "mailto", "tel", "sms", "cid"])

/** One tag is never this long; a longer one is a quote left open. */
const MAX_TAG = 6_000

type Attribute = { name: string; value: string | null }
type Tag = { name: string; attributes: Attribute[]; closed: boolean }

const isSpace = (c: string) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f" || c === "/" || c === EDGE

/** Reads the tag that starts at `<` the way a browser does. */
function readTag(text: string, start: number): Tag {
  const end = Math.min(text.length, start + MAX_TAG)
  let i = start + 1
  if (text[i] === "/") i++
  let from = i
  while (i < end && !/[\s/>]/.test(text[i])) i++
  const tag: Tag = { name: text.slice(from, i).toLowerCase(), attributes: [], closed: false }
  while (i < end) {
    while (i < end && isSpace(text[i])) i++
    if (i >= end) break
    if (text[i] === ">") {
      tag.closed = true
      break
    }
    from = i
    i++ // a first "=" is part of the name
    while (i < end && !/[\s/>=]/.test(text[i])) i++
    const name = text.slice(from, i).toLowerCase()
    let j = i
    while (j < end && /\s/.test(text[j])) j++
    if (text[j] !== "=") {
      tag.attributes.push({ name, value: null })
      continue
    }
    j++
    while (j < end && /\s/.test(text[j])) j++
    const quote = text[j]
    if (quote === '"' || quote === "'") {
      const close = text.indexOf(quote, j + 1)
      if (close === -1 || close >= end) {
        tag.attributes.push({ name, value: text.slice(j + 1, end) })
        return tag
      }
      tag.attributes.push({ name, value: text.slice(j + 1, close) })
      i = close + 1
    } else {
      from = j
      while (j < end && !/[\s>]/.test(text[j])) j++
      tag.attributes.push({ name, value: text.slice(from, j) })
      i = j
    }
  }
  return tag
}

/** Is this address safe? `VALUE` may be the whole start of it, never part of it. */
function isSafeAddress(raw: string): boolean {
  // Each side of an if/else is an address of its own.
  const value = squash(decodeEntities(raw))
  const whole = value.replace(MARKS, "")
  if (/^[^/?#]*:/.test(whole) && !SAFE_SCHEMES.has(whole.slice(0, whole.indexOf(":")).toLowerCase())) {
    // `{{#if a}}https://x{{/if}}` still reads as https; anything else is refused.
    return false
  }
  for (const side of value.split(EDGE)) {
    const scheme = /^([^/?#]*?):/.exec(side)?.[1]
    if (scheme !== undefined && !SAFE_SCHEMES.has(scheme.toLowerCase())) return false
  }
  return true
}

const CSS_REFUSED: Array<{ re: RegExp; message: string }> = [
  { re: /@import(?![\w-])/i, message: "@import isn't allowed in an email. Put the styles in the email itself." },
  { re: /expression\s*\(|-moz-binding|behaviou?r\s*:\s*url/i, message: "Styles that run code aren't allowed in an email." },
  {
    re: /url\(\s*["']?\s*(?!https?:|cid:|#|\u0001|["')\s])[^"')\s:]*:/i,
    message: "Pictures in styles must start with https://.",
  },
]

export function findHtmlProblems(source: string): HtmlProblem[] {
  const flat = flattenTemplate(source)
  const problems: HtmlProblem[] = [...flat.problems]
  const { text } = flat
  const add = (message: string, at: number) => problems.push({ message, line: flat.lineAt(at) })

  // 1. Every tag, wherever it is written.
  for (let at = text.indexOf("<"); at !== -1; at = text.indexOf("<", at + 1)) {
    const next = text[at + 1] === "/" ? text[at + 2] : text[at + 1]
    if (next === VALUE || next === EDGE) {
      add("A tag's name can't come from {{…}}. Write < as &lt; if you mean the sign.", at)
      continue
    }
    // `< script>` is only text to a browser, but no email needs it.
    const spaced = /^<\s+\/?\s*([a-z]+)/i.exec(text.slice(at, at + 60))
    if (spaced && REFUSED.has(spaced[1].toLowerCase())) add(REFUSED.get(spaced[1].toLowerCase())!, at)
    if (!next || !/[a-z]/i.test(next)) continue

    const tag = readTag(text, at)
    const plain = tag.name.replace(MARKS, "")
    if (plain !== tag.name) {
      add("A tag's name can't come from {{…}}.", at)
    }
    // `<svg:script>` and `<x:iframe>` count as what they end in.
    const refused = REFUSED.get(plain) ?? REFUSED.get(plain.split(":").pop()!)
    if (refused) {
      add(refused, at)
      continue
    }
    if (!tag.closed) {
      add(`The <${plain.slice(0, 20)}> tag is never closed. Check its quotes and its >.`, at)
      return problems
    }
    if (plain === "meta" && text[at + 1] !== "/" && !isSafeMeta(tag)) add(META_MESSAGE, at)
    for (const a of tag.attributes) {
      const name = a.name.replace(MARKS, "")
      if (a.name.includes(VALUE)) add("An attribute's name can't come from {{…}}.", at)
      if (/^on[a-z]/.test(name.replace(/^["'<]+/, ""))) add(HANDLER_MESSAGE, at)
      else if (NEVER_ATTRIBUTES.has(name)) add(`"${name}" isn't allowed in an email.`, at)
      else if (a.value !== null && URL_ATTRIBUTES.has(name) && !isSafeAddress(a.value)) add(LINK_MESSAGE, at)
      else if (a.value !== null && name === "style") {
        const css = decodeCss(decodeEntities(a.value))
        for (const c of CSS_REFUSED) if (c.re.test(css)) add(c.message, at)
      }
    }
  }

  // 2. The same dangers anywhere at all: a quote opened in one side of an
  //    {{#if}} and closed in the other cannot hide them from a plain search.
  //    (Everyday words such as "one" and "online" are no event's name.)
  const handler =
    /[\s"'/\u0001\u0002]on(?!(?:e|es|eself|ly|ce|to|us|line|site|set|ward|wards|going|board|ions?)\b)[a-z\u0001\u0002]+\s*=/i.exec(text)
  if (handler) add(HANDLER_MESSAGE, handler.index)
  const lines = text.split("\n")
  const whole = squash(decodeEntities(text)).replace(MARKS, "")
  if (/(java|vb|live)script:/i.test(whole)) {
    let offset = 0
    let found = 0
    for (const l of lines) {
      if (/(java|vb|live)script:/i.test(squash(decodeEntities(l)).replace(MARKS, ""))) {
        found = offset
        break
      }
      offset += l.length + 1
    }
    add(LINK_MESSAGE, found)
  }

  // 3. Style sheets.
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)(?:<\/style|$)/gi)) {
    const css = decodeCss(m[1]).replace(MARKS, "")
    for (const c of CSS_REFUSED) if (c.re.test(css)) add(c.message, m.index ?? 0)
  }
  return problems
}

function isSafeMeta(tag: Tag): boolean {
  const names = tag.attributes.map((a) => a.name)
  if (names.some((n) => !["charset", "name", "content", "http-equiv"].includes(n))) return false
  // A repeated attribute is read differently by different mail apps.
  if (new Set(names).size !== names.length) return false
  const get = (n: string) => {
    const a = tag.attributes.find((x) => x.name === n)
    return a ? decodeEntities(a.value ?? "").trim().toLowerCase() : null
  }
  const equiv = get("http-equiv")
  if (equiv !== null) return SAFE_HTTP_EQUIV.has(equiv) && get("name") === null
  const name = get("name")
  if (name !== null) return SAFE_META_NAMES.has(name)
  return get("charset") !== null
}

/** One sentence per kind of problem, with the first line it is on. */
export function describeProblems(problems: HtmlProblem[]): string[] {
  const seen = new Map<string, number | null>()
  for (const p of problems) if (!seen.has(p.message)) seen.set(p.message, p.line)
  return [...seen].map(([message, line]) => (line ? `Line ${line}: ${message}` : message))
}
