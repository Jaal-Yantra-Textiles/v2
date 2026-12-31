/**
 * What a stored brief answer looks like, and how it reads (#2608).
 *
 * Pure and import-free: the admin page, the CRM note and anything that later
 * turns a brief into a request all read answers through here, so an answer
 * that is an object never shows as "[object Object]".
 */

/** One colour on a `colours` question. Always a hex, a name, or both. */
export type BriefColour = { hex: string | null; name: string | null; quantity: number | null }

/**
 * One pick on a choice / multi_choice question. A plain string unless the
 * question lets the buyer add her own words (`allow_custom`).
 */
export type BriefPick = string | { value: string; note: string } | { other: string }

export const BRIEF_HEX = /^#[0-9a-f]{6}$/i

/** A preset on a `colours` question: "Deep maroon #6b1f2a", "#6b1f2a" or "Undyed". */
export const parseColourPreset = (preset: string): { hex: string | null; name: string | null } => {
  const m = /^(.*?)\s*(#[0-9a-f]{6})$/i.exec(preset.trim())
  if (!m) return { hex: null, name: preset.trim() || null }
  return { hex: m[2].toLowerCase(), name: m[1].trim() || null }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

/** A string or number as text; anything else is nothing to read. */
const plain = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "")

export const colourText = (c: Partial<BriefColour>): string => {
  const name = plain(c.name)
  const hex = plain(c.hex)
  const shade = name && hex ? `${name} (${hex})` : name || hex
  const pieces = plain(c.quantity)
  return shade && pieces ? `${shade} × ${pieces}` : shade
}

/** Any other object or list: its plain values, never "[object Object]". */
const objectText = (v: object): string => Object.values(v).map(plain).filter(Boolean).join(" ")

const entryText = (kind: string, v: unknown): string => {
  if (v === null || v === undefined) return ""
  if (typeof v === "boolean") return v ? "Yes" : "No"
  if (typeof v !== "object") return String(v)
  if (!isObject(v)) return objectText(v)
  if (kind === "file") return plain(v.name) || plain(v.url)
  if (kind === "colours") return colourText(v as Partial<BriefColour>)
  if (typeof v.other === "string") return `Other: ${v.other}`
  if (typeof v.value === "string") return plain(v.note) ? `${v.value} (${plain(v.note)})` : v.value
  return objectText(v)
}

/** The answer in words, or null when there is none. */
export const briefAnswerText = (q: { kind: string; answer?: unknown }): string | null => {
  const parts = (Array.isArray(q.answer) ? q.answer : [q.answer]).map((v) => entryText(q.kind, v)).filter(Boolean)
  return parts.length ? parts.join(", ") : null
}
