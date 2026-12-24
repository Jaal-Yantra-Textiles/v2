/**
 * Value rules shared by every element and brand token.
 *
 * The shell document is DATA the storefront renders without looking at it
 * again, so each rule here is the only check a value ever gets. None of these
 * schemas transform their input: a value that passes is stored exactly as sent.
 *
 * Framework-free on purpose (zod only) so the same file can be copied into the
 * storefront and the partner app.
 */
import { z } from "zod"

const ALLOWED_LINK_SCHEMES = ["http", "https", "mailto", "tel"]

/** Whitespace, control characters and the characters that end an attribute. */
const hasUnsafeUrlChar = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c <= 0x20 || c === 0x7f) return true
  }
  return /[\\<>"'`]/.test(s)
}

const schemeOf = (s: string): string | null => {
  const m = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(s)
  return m ? m[1].toLowerCase() : null
}

/**
 * A link a visitor may follow: http(s), mailto, tel, or a path on the shop
 * itself ("/store", "#faq"). `javascript:`, `data:` and protocol-relative
 * ("//host") links are refused.
 */
export function isSafeLink(s: unknown): boolean {
  if (typeof s !== "string" || s.length === 0 || s.length > 2048) return false
  if (hasUnsafeUrlChar(s)) return false
  if (s.startsWith("//")) return false
  if (pageIdOfLink(s) !== null) return true
  const scheme = schemeOf(s)
  if (scheme === null) return true
  if (!ALLOWED_LINK_SCHEMES.includes(scheme)) return false
  if (scheme === "http" || scheme === "https") {
    return /^https?:\/\/[^/?#]+/i.test(s)
  }
  return s.length > scheme.length + 1
}

/**
 * The page id of a `page:<id>` link, or null when the link is not one.
 * Whether that page exists is checked against the document (validateShell).
 */
export function pageIdOfLink(s: unknown): string | null {
  if (typeof s !== "string") return null
  const m = /^page:([a-z][a-z0-9_-]{0,47})$/.exec(s)
  return m ? m[1] : null
}

/** True when the URL goes through Cloudflare's `/cdn-cgi/` path. */
export function isCdnCgiWrapped(s: string): boolean {
  return /\/cdn-cgi\//i.test(s)
}

/**
 * Take a Cloudflare-resizer URL back to the photo it wraps.
 * A stored wrapped URL gets wrapped a second time by the main store and 404s,
 * so the shell never keeps one.
 */
export function unwrapCdnCgi(url: string): string {
  let out = url
  for (let i = 0; i < 5; i++) {
    const m = /^(https?:\/\/[^/]+)?\/cdn-cgi\/image\/[^/]+\/(.+)$/i.exec(out)
    if (!m) break
    const rest = m[2]
    out = /^https?:\/\//i.test(rest) ? rest : `${m[1] ?? ""}/${rest}`
  }
  return out
}

/**
 * An image the storefront may load: absolute http(s) or a path on the shop.
 * Never `data:`, never a Cloudflare-resizer wrapped URL.
 */
export function isSafeImageUrl(s: unknown): boolean {
  if (typeof s !== "string" || s.length === 0 || s.length > 2048) return false
  if (hasUnsafeUrlChar(s)) return false
  if (isCdnCgiWrapped(s)) return false
  if (s.startsWith("//")) return false
  const scheme = schemeOf(s)
  if (scheme === null) return s.startsWith("/")
  if (scheme !== "http" && scheme !== "https") return false
  return /^https?:\/\/[^/?#]+/i.test(s)
}

const TAG_LIKE = /<\s*\/?\s*[a-zA-Z!][^<>]*>/

/** Plain words only: anything shaped like an HTML tag is refused. */
export function isPlainText(s: unknown): boolean {
  return typeof s === "string" && !TAG_LIKE.test(s)
}

/** Remove tag-shaped runs from text (used only when converting old themes). */
export function stripTags(s: string): string {
  let out = s
  for (let i = 0; i < 10 && TAG_LIKE.test(out); i++) {
    out = out.replace(new RegExp(TAG_LIKE.source, "g"), "")
  }
  return out
}

export const LINK_RULE =
  "a link: http(s)://…, mailto:, tel:, a path on the shop such as /store or #faq, or page:<page id> for a custom page"
export const IMAGE_RULE =
  "an image URL: http(s)://… or a path starting with /, not wrapped in /cdn-cgi/"
export const TEXT_RULE = "plain text, no HTML tags"
export const HEX_RULE = "a 6-digit hex colour such as #7c3aed"
export const CSS_LENGTH_RULE =
  "a CSS length such as 0px, 12px, 1.5rem, 60vh or 100%"
export const FONT_RULE =
  "a font name (letters, digits, spaces, commas, quotes, hyphens)"

export const text = (max: number, min = 0) =>
  z.string().min(min).max(max).refine(isPlainText, { message: TEXT_RULE })

/**
 * `ref` marks what a value points at, so the description a model reads says
 * so and `validateRefs` can check it against what the store really has.
 */
export const link = () =>
  z.string().refine(isSafeLink, { message: LINK_RULE }).meta({ ref: "link" })

export const imageUrl = () =>
  z.string().refine(isSafeImageUrl, { message: IMAGE_RULE }).meta({ ref: "media" })

export const HANDLE_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/
export const HANDLE_RULE =
  "a handle exactly as the store's catalogue lists it (lowercase letters, digits, hyphens)"

const handle = (ref: "product" | "collection") =>
  z.string().max(200).regex(HANDLE_PATTERN, { message: HANDLE_RULE }).meta({ ref })

export const productHandle = () => handle("product")
export const collectionHandle = () => handle("collection")

export const hexColor = () =>
  z.string().regex(/^#[0-9a-fA-F]{6}$/, { message: HEX_RULE })

export const cssLength = () =>
  z
    .string()
    .regex(/^(0|\d{1,4}(\.\d{1,2})?(px|rem|em|%|vh|svh|dvh|vw))$/, {
      message: CSS_LENGTH_RULE,
    })

export const fontFamily = () =>
  z.string().regex(/^[A-Za-z0-9 ,'"_-]{1,120}$/, { message: FONT_RULE })

export const ANIMATION_TYPES = [
  "none",
  "fade-up",
  "fade-in",
  "fade-down",
  "slide-left",
  "slide-right",
  "zoom-in",
  "zoom-out",
] as const
