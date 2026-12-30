/**
 * Change words inside a page block without touching the rest of it (#3033).
 *
 * A block's `content` can be plain text, HTML, or a rich text document with
 * pictures and videos between its paragraphs. Sending a whole new `body` to
 * fix one sentence would drop those, so a caller names the words to find and
 * the words to put there instead. Each `find` must be there exactly once:
 * nothing is changed when it is missing or when it is not clear which is meant.
 */
import { MedusaError } from "@medusajs/framework/utils"

export type TextEdit = { find: string; replace: string }

/** Keys that hold structure or an address, never words a reader sees. */
const NOT_WORDS = new Set(["type", "id", "src", "href", "url", "link", "image_url", "target", "rel", "class", "style", "align"])

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

const looksLikeHtml = (s: string) => s.trim().startsWith("<")
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const countIn = (s: string, find: string) => s.split(find).length - 1

/** Runs `fn` over every reader-facing string, returning a changed copy. */
function mapWords(value: unknown, fn: (s: string) => string): unknown {
  if (typeof value === "string") return fn(value)
  if (Array.isArray(value)) return value.map((v) => mapWords(v, fn))
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, NOT_WORDS.has(k) ? v : mapWords(v, fn)]))
  }
  return value
}

export function replaceTextInContent(content: Record<string, unknown>, edits: TextEdit[]): Record<string, unknown> {
  let next: unknown = content
  edits.forEach(({ find, replace }, i) => {
    let count = 0
    mapWords(next, (s) => {
      count += countIn(s, find)
      return s
    })
    if (count !== 1) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        count === 0
          ? `replace_text[${i}]: those words are not in this block. Copy them exactly from the block, from one paragraph and one run of text (words in bold or in a link are stored apart). Nothing was changed.`
          : `replace_text[${i}]: those words are in this block ${count} times. Send a longer piece of the text, so only one place matches. Nothing was changed.`
      )
    }
    next = mapWords(next, (s) =>
      // A function, so `$&` and the like in the new words stay as typed.
      s.replace(find, () => (looksLikeHtml(s) ? escapeHtml(replace) : replace))
    )
  })
  return next as Record<string, unknown>
}
