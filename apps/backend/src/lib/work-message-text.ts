import { MedusaError } from "@medusajs/framework/utils"

/**
 * PURE rules for the words in a producer ↔ maker message.
 *
 * Plain text only. A way to be reached or paid outside JYT is refused rather
 * than quietly cut out: the sender must always see the exact words that go.
 */
export const MAX_WORK_MESSAGE = 500

const refuse = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

/** Tags out, with the insides of script and style. Repeats, so `<<b>script>` cannot rebuild one. */
export function stripHtml(input: string): string {
  let out = input
  for (let i = 0; i < 10; i++) {
    const next = out
      .replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, " ")
      .replace(/<!--[\s\S]*?(-->|$)/g, " ")
      .replace(/<\/?[a-z!][^<>]*(>|$)/gi, " ")
    if (next === out) return out
    out = next
  }
  return out.replace(/[<>]/g, " ")
}

/** Same words in plain digits and letters, for checking only. */
const forChecking = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .replace(/[૦-૯]/g, (d) => String(d.charCodeAt(0) - 0x0ae6))

/**
 * A phone number, and not a date, a list of sizes or a price: nine digits or
 * more in a row, or up to four groups that add up to one with a long group.
 */
export function hasPhoneNumber(text: string): boolean {
  const t = forChecking(text).replace(/\b(?:\d{4}([-/.])\d{1,2}\1\d{1,2}|\d{1,2}([-/.])\d{1,2}\2\d{2,4})\b/g, " ")
  if (/\d{9,}/.test(t)) return true
  for (const m of t.match(/\+?\(?\d[\d ().-]{7,}\d/g) ?? []) {
    const groups = m.split(/\D+/).filter(Boolean)
    const digits = groups.join("").length
    if (digits < 10 || digits > 13) continue
    if (m.startsWith("+") || (groups.length <= 4 && groups.some((g) => g.length >= 4) && groups.some((g) => g.length !== 4))) return true
  }
  return false
}

const SCHEME = /(?:https?|upi|tel|mailto|whatsapp):|\bwww\./i
const TLD = "com|in|co|org|net|me|io|app|link|ly|shop|store|page|site|xyz|info|biz|pay|gl|gle"
/** `shop.in` or `SHOP.IN`, but not `Done.In blue`: a full stop with no space after it. */
const DOMAIN = new RegExp(`\\b[A-Za-z0-9-]+\\.(?:${TLD}|${TLD.toUpperCase()})\\b`)
/** An email address or a UPI id. */
const HANDLE = /[\w.+-]+\s?@\s?[a-z][\w.-]+/i

/** The words that will be sent, or a refusal a person can act on. */
export function cleanWorkMessage(input: unknown): string {
  const text = stripHtml(String(input ?? ""))
    // Control and direction marks out; the joiners Hindi needs stay.
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  if (!/[\p{L}\p{N}]/u.test(text)) throw refuse("Write the message first.")
  if (text.length > MAX_WORK_MESSAGE)
    throw refuse(`Keep it under ${MAX_WORK_MESSAGE} characters. This is ${text.length}.`)
  const checked = forChecking(text)
  if (SCHEME.test(checked) || DOMAIN.test(checked)) throw refuse("Links are not allowed in these messages. Take it out and send again.")
  if (HANDLE.test(checked))
    throw refuse("Email addresses and UPI ids are not allowed in these messages. Take it out and send again.")
  if (hasPhoneNumber(text))
    throw refuse("Phone numbers are not allowed in these messages. Take it out and send again.")
  return text
}

/** A partner's or design's name on one line, safe inside a title. */
export const oneLine = (value: unknown, fallback: string, max = 60): string => {
  const s = stripHtml(String(value ?? "")).replace(/\s+/g, " ").trim()
  return !s ? fallback : s.length > max ? `${s.slice(0, max - 1)}…` : s
}
