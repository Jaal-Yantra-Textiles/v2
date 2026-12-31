/**
 * The sizes of a design as a form: one entry per size, one box per measurement.
 * PURE. Every name and value the design holds is in the form, also the ones it
 * does not know, so saving can never drop one without the producer seeing it.
 */
import { type DesignSize, deriveDesignSizes } from "./design-spec"

export const SUGGESTED = ["chest", "length", "shoulder", "sleeve", "waist", "hip"] as const
export const QUICK_LETTERS = ["S", "M", "L", "XL"]
export const QUICK_NUMBERS = ["38", "40", "42", "44"]

export type SizeEntry = {
  /** The name it had when the form was opened; null for a new one. */
  was: string | null
  name: string
  /** One per measurement, in the order of `measurements`. "" = not known. */
  values: string[]
}
export type SizesForm = { measurements: string[]; sizes: SizeEntry[] }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The value as it is written in a box. */
const written = (v: unknown): string =>
  v == null ? "" : typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : JSON.stringify(v)

/** What one size holds, as name → value. Very old designs hold a bare text or number: it goes under `note`. */
const entriesOf = (measurements: unknown, note: string): Array<[string, string]> => {
  if (measurements == null) return []
  if (typeof measurements !== "object" || Array.isArray(measurements)) return [[note, written(measurements)]]
  return Object.entries(measurements as Record<string, unknown>).map(([k, v]) => [k, written(v)])
}

/** The design as the server gives it; its type does not name the sizes. */
type DesignLike = object | null | undefined
export const sizesOf = (design: DesignLike): DesignSize[] => {
  const d = design as { size_sets?: any; custom_sizes?: any } | null | undefined
  return deriveDesignSizes(d?.size_sets, d?.custom_sizes)
}

export const toForm = (design: DesignLike, note: string): SizesForm => {
  const sizes = sizesOf(design).map((s) => ({ label: s.label, entries: new Map(entriesOf(s.measurements, note)) }))
  const measurements = [...new Set(sizes.flatMap((s) => [...s.entries.keys()]))]
  return {
    measurements: measurements.length ? measurements : ["chest", "length"],
    sizes: sizes.map((s) => ({
      was: s.label,
      name: s.label,
      values: (measurements.length ? measurements : ["chest", "length"]).map((m) => s.entries.get(m) ?? ""),
    })),
  }
}

/** "96", "96.5" and "96,5" are numbers. "1,234.5", "38 in" and "-3" are not. */
export const readNumber = (text: string): number | null => {
  const s = text.trim().replace(",", ".")
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export const hasMeasurement = (measurements: string[], name: string) => measurements.some((m) => same(m, name))

export type SizeProblem = { size: number; value?: number; what: "nameEmpty" | "nameTwice" | "number" | "oldText"; text?: string }

/** Everything that stops the sizes from being saved. `start` is the form as it was opened, to know old text from a slip. */
export const problems = (form: SizesForm, start: SizesForm): SizeProblem[] => {
  const out: SizeProblem[] = []
  form.sizes.forEach((s, i) => {
    if (!s.name.trim()) out.push({ size: i, what: "nameEmpty" })
    else if (form.sizes.some((o, j) => j < i && same(o.name, s.name))) out.push({ size: i, what: "nameTwice" })
    form.measurements.forEach((m, c) => {
      const text = (s.values[c] ?? "").trim()
      if (!text || readNumber(text) != null) return
      const before = start.sizes.find((o) => o.was != null && o.was === s.was)?.values[start.measurements.indexOf(m)]
      out.push(before === text ? { size: i, value: c, what: "oldText", text } : { size: i, value: c, what: "number" })
    })
  })
  return out
}

/** The body the server takes: it REPLACES the list, so every size is in it. Call it only with no `problems`. */
export const toSizeSets = (form: SizesForm): Array<{ size_label: string; measurements: Record<string, number> }> =>
  form.sizes.map((s) => ({
    size_label: s.name.trim(),
    measurements: Object.fromEntries(
      form.measurements.flatMap((m, c) => {
        const n = readNumber(s.values[c] ?? "")
        return n == null ? [] : [[m, n] as const]
      })
    ),
  }))

/** The sizes as one text, whatever order they come in: the same text means nobody changed them. */
export const fingerprint = (design: DesignLike): string =>
  JSON.stringify(
    sizesOf(design)
      .map((s) => [
        s.label,
        entriesOf(s.measurements, "")
          .filter(([, v]) => v !== "")
          .sort(([a], [b]) => (a < b ? -1 : 1)),
      ])
      .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1))
  )

/** A size that was there is gone, has another name, or has other measurements. */
export const changesOld = (form: SizesForm, start: SizesForm): boolean =>
  start.sizes.some((o) => {
    const now = form.sizes.find((s) => s.was === o.was)
    if (!now || now.name.trim() !== o.name) return true
    return start.measurements.some((m, c) => (now.values[form.measurements.indexOf(m)] ?? "").trim() !== o.values[c])
  })
