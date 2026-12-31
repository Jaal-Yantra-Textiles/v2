/**
 * #2608 S1 — the buyer's answers on a quote brief, checked against each
 * question's kind before anything is stored. An answer that doesn't fit is
 * refused with the question named, never coerced into something she didn't say.
 */

import { isDeepStrictEqual } from "util"

import { BRIEF_HEX, parseColourPreset, type BriefColour, type BriefPick } from "../../../lib/brief-answer-text"

export const BRIEF_QUESTION_KINDS = [
  "text",
  "long_text",
  "number",
  "choice",
  "multi_choice",
  "colours",
  "date",
  "boolean",
  "link",
  "file",
] as const

export type BriefQuestionLike = {
  key: string
  label: string
  kind: string
  options?: string[] | null
  required?: boolean
  /** choice / multi_choice: a note per pick, and an "Other" of her own. */
  allow_custom?: boolean | null
  /** colours: only the presets. */
  only_listed?: boolean | null
  /** colours: the pieces must add up to the part's quantity. */
  must_add_up?: boolean | null
  part_id?: string | null
}

/** Asked when a brief is created without its own list. */
export const DEFAULT_BRIEF_QUESTIONS: Array<BriefQuestionLike & { help?: string }> = [
  { key: "quantity", label: "How many pieces?", kind: "number", required: true, help: "Your best guess is fine; it decides the estimate." },
  { key: "size", label: "Size and shape", kind: "text", help: "e.g. round crossbody, 22 cm across, 6 cm deep" },
  { key: "print_spots", label: "Where should the print or painting go?", kind: "multi_choice", options: ["Front", "Back", "Flap", "Strap", "Inside lining"] },
  { key: "colours", label: "Colours", kind: "colours", help: "Fabric colour and print/paint colours" },
  { key: "leather", label: "Leather or non-leather?", kind: "choice", options: ["Leather", "Non-leather", "Not sure yet"] },
  { key: "artwork", label: "Upload your artwork or references", kind: "file", help: "Images or PDF, up to 10 MB each, up to 10 files" },
  { key: "references", label: "Or a link to them", kind: "link", help: "A Drive, Dropbox or Pinterest link" },
  { key: "deadline", label: "When do you need them?", kind: "date" },
  { key: "notes", label: "Anything else we should know?", kind: "long_text" },
]

export class BriefAnswerError extends Error {}

/** One uploaded file on a `file` question. Written by the upload route only. */
export type BriefFileAnswer = { url: string; name: string; type: string; size: number; uploaded_at: string }

export const BRIEF_FILE_MAX_BYTES = 10 * 1024 * 1024
export const BRIEF_FILE_MAX_COUNT = 10
export const BRIEF_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml", "application/pdf"]

export const BRIEF_COLOUR_MAX_COUNT = 20
export const BRIEF_COLOUR_NAME_MAX = 120
export const BRIEF_NOTE_MAX = 300
export const BRIEF_COLOUR_QUANTITY_MAX = 100_000

/**
 * Her own words beside a pick or a colour: one line, no control characters
 * (a NUL cannot be stored at all), no markup.
 */
const ownWords = (raw: unknown, max: number, what: string, refuse: (why: string) => never): string | null => {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== "string") return refuse(`${what} should be text`)
  // eslint-disable-next-line no-control-regex
  const s = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  if (/[<>]/.test(s)) return refuse(`${what} can't contain < or >`)
  if (s.length > max) return refuse(`${what} is too long (up to ${max} characters)`)
  return s || null
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)

/** One pick: an option, an option with a note, or her own "Other". Null = nothing said. */
const readPick = (q: BriefQuestionLike, raw: unknown, refuse: (why: string) => never): BriefPick | null => {
  const options = q.options ?? []
  const known = (v: string) => (options.includes(v) ? v : refuse(`pick one of: ${options.join(", ")}`))
  if (!isObject(raw)) return known(String(raw))
  if (!q.allow_custom) return refuse("pick from the list; this question takes no extra text")
  if ("other" in raw) {
    const other = ownWords(raw.other, BRIEF_NOTE_MAX, "your own answer", refuse)
    return other ? { other } : null
  }
  if (typeof raw.value !== "string") return refuse(`pick one of: ${options.join(", ")}`)
  const value = known(raw.value)
  const note = ownWords(raw.note, BRIEF_NOTE_MAX, `the note on ${value}`, refuse)
  // No note = the plain string every older answer already is.
  return note ? { value, note } : value
}

const pickKey = (p: BriefPick) => (typeof p === "string" ? `v:${p}` : "other" in p ? "other" : `v:${p.value}`)

const readColour = (raw: unknown, refuse: (why: string) => never): BriefColour | null => {
  if (!isObject(raw)) return refuse("add each colour with the picker, or type its name")
  const blank = (v: unknown) => v === null || v === undefined || v === ""
  let hex: string | null = null
  if (!blank(raw.hex)) {
    if (typeof raw.hex !== "string" || !BRIEF_HEX.test(raw.hex)) return refuse("a colour code looks like #6b1f2a")
    hex = raw.hex.toLowerCase()
  }
  const name = ownWords(raw.name, BRIEF_COLOUR_NAME_MAX, "a colour name", refuse)
  let quantity: number | null = null
  if (!blank(raw.quantity)) {
    const n = raw.quantity
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > BRIEF_COLOUR_QUANTITY_MAX) {
      return refuse("the pieces for a colour should be a whole number, 1 or more")
    }
    quantity = n
  }
  if (!hex && !name) return quantity ? refuse("pick or name the colour for each number of pieces") : null
  return { hex, name, quantity }
}

/**
 * Her colours as the listed ones, or a refusal. Half a colour ("Navy" with no
 * code) becomes the listed one; the same colour twice is one line.
 */
const listedColours = (q: BriefQuestionLike, colours: BriefColour[], refuse: (why: string) => never): BriefColour[] => {
  const presets = (q.options ?? []).map(parseColourPreset)
  const picked = new Map<number, BriefColour>()
  for (const c of colours) {
    const i = presets.findIndex(
      (p) => (!c.hex || c.hex === p.hex) && (!c.name || c.name.toLowerCase() === (p.name ?? "").toLowerCase())
    )
    if (i < 0) return refuse(`pick from the listed colours: ${(q.options ?? []).join(", ")}`)
    const quantity = (picked.get(i)?.quantity ?? 0) + (c.quantity ?? 0)
    picked.set(i, { ...presets[i], quantity: quantity || null })
  }
  return [...picked.values()]
}

/**
 * `current` is what is stored now. For a `file` question the buyer may only
 * REMOVE files (send back a subset of the stored URLs): adding goes through the
 * upload route, so a URL she types can never become "her artwork".
 */
export const validateBriefAnswer = (q: BriefQuestionLike, raw: unknown, current?: unknown): unknown => {
  const refuse: (why: string) => never = (why) => {
    throw new BriefAnswerError(`"${q.label}": ${why}`)
  }
  if (raw === null || raw === undefined || raw === "") return null

  switch (q.kind) {
    case "text":
    case "long_text": {
      if (typeof raw !== "string") refuse("expected text")
      const s = (raw as string).trim()
      if (s.length > (q.kind === "text" ? 500 : 5000)) refuse("too long")
      return s || null
    }
    case "number": {
      const n = typeof raw === "number" ? raw : Number(String(raw).trim())
      if (!Number.isFinite(n) || n < 0) refuse("expected a number")
      return n
    }
    case "boolean":
      if (typeof raw !== "boolean") refuse("expected yes or no")
      return raw
    case "date": {
      const s = String(raw)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(s).getTime())) refuse("expected a date (YYYY-MM-DD)")
      return s
    }
    case "link": {
      const s = String(raw).trim()
      let url: URL | null = null
      try {
        url = new URL(s)
      } catch {
        refuse("expected a link starting with https://")
      }
      if (url!.protocol !== "https:" && url!.protocol !== "http:") refuse("expected a web link")
      return s
    }
    case "choice":
      if (Array.isArray(raw)) return refuse("pick only one")
      return readPick(q, raw, refuse)
    case "multi_choice": {
      if (!Array.isArray(raw)) return refuse("expected a list")
      // The same option twice is one pick; the last one said wins.
      const picked = new Map<string, BriefPick>()
      for (const x of raw) {
        const p = readPick(q, x, refuse)
        if (p) picked.set(pickKey(p), p)
      }
      return picked.size ? [...picked.values()] : null
    }
    case "colours": {
      // Typed in one box by a shop page from before the colour picker: kept as typed.
      if (typeof raw === "string") {
        const s = raw.trim()
        if (s.length > 500) refuse("too long")
        return s || null
      }
      if (!Array.isArray(raw)) return refuse("expected a list of colours")
      if (raw.length > BRIEF_COLOUR_MAX_COUNT) return refuse(`up to ${BRIEF_COLOUR_MAX_COUNT} colours`)
      const colours = raw.map((x) => readColour(x, refuse)).filter((c): c is BriefColour => !!c)
      const kept = q.only_listed ? listedColours(q, colours, refuse) : colours
      return kept.length ? kept : null
    }
    case "file": {
      const stored = (Array.isArray(current) ? current : []) as BriefFileAnswer[]
      const keep = new Set((Array.isArray(raw) ? raw : []).map((x: any) => (typeof x === "string" ? x : x?.url)))
      const next = stored.filter((f) => keep.has(f.url))
      if (keep.size > next.length) refuse("files can only be added by uploading them")
      return next.length ? next : null
    }
    default:
      return refuse("unknown question type")
  }
}

const CHOICE_KINDS = ["choice", "multi_choice"]

/** Answers other code reads by key, and the kinds it can read them as. */
const KEY_KINDS: Record<string, string[]> = {
  quantity: ["number"],
  email: ["text"],
  deadline: ["date", "text"],
}

/**
 * Whether a question makes sense as set up by the admin. Returns the problem
 * in words, or null.
 */
export const questionProblem = (q: BriefQuestionLike): string | null => {
  const needs = KEY_KINDS[q.key]
  if (needs && !needs.includes(q.kind)) {
    return `"${q.key}" is read elsewhere (the estimate, the timeline or the CRM), so its kind must be ${needs.join(" or ")}.`
  }
  const isChoice = CHOICE_KINDS.includes(q.kind)
  if (isChoice && !q.options?.length) return `A "${q.kind}" question needs options.`
  if (q.options?.length && !isChoice && q.kind !== "colours") {
    return `Only a choice or colours question has options; this one is "${q.kind}".`
  }
  if (q.allow_custom && !isChoice) return `allow_custom is for choice and multi_choice questions; this one is "${q.kind}".`
  if (q.only_listed && (q.kind !== "colours" || !q.options?.length)) {
    return "only_listed is for a colours question with preset colours."
  }
  if (q.must_add_up && (q.kind !== "colours" || !q.part_id)) {
    return "must_add_up is for a colours question inside a part: the pieces are counted against that part."
  }
  if (q.part_id && q.key === "quantity") return "A part has its own number of pieces, so the quantity question cannot go inside one."
  if (q.kind === "colours") {
    if ((q.options?.length ?? 0) > 40) return "Up to 40 preset colours."
    const bad = (q.options ?? []).find((o) => {
      const { hex, name } = parseColourPreset(o)
      return (!hex && !name) || /[#<>]/.test(name ?? "") || (name?.length ?? 0) > BRIEF_COLOUR_NAME_MAX
    })
    if (bad !== undefined) return `Preset colour "${bad}" should look like "Deep maroon #6b1f2a", "#6b1f2a" or "Undyed".`
  }
  return null
}

/**
 * Whether what she already answered still means the same on the changed
 * question. Anything that would have to be altered or dropped does not fit.
 */
export const answerFits = (q: BriefQuestionLike, answer: unknown): boolean => {
  if (answer === null || answer === undefined || (Array.isArray(answer) && !answer.length)) return true
  try {
    return isDeepStrictEqual(validateBriefAnswer(q, answer, answer), answer)
  } catch (e) {
    if (e instanceof BriefAnswerError) return false
    throw e
  }
}

/**
 * A question limited to some styles applies only when she picked one of them.
 * No list = every style. No picks yet = every question (nothing to narrow by).
 */
export const questionApplies = (
  q: { option_ids?: unknown },
  selectedOptionIds: string[] | null | undefined
): boolean => {
  const only = Array.isArray(q.option_ids) ? (q.option_ids as string[]) : []
  if (!only.length || !selectedOptionIds?.length) return true
  return only.some((id) => selectedOptionIds.includes(id))
}

/** Required questions still unanswered, by label. */
export const missingRequired = (
  questions: Array<BriefQuestionLike & { answer?: unknown; option_ids?: unknown }>,
  selectedOptionIds?: string[] | null
): string[] =>
  questions
    .filter((q) => q.required)
    .filter((q) => questionApplies(q, selectedOptionIds))
    .filter((q) => q.answer === null || q.answer === undefined || (Array.isArray(q.answer) && !q.answer.length))
    .map((q) => q.label)
