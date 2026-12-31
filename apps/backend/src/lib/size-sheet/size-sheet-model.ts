/**
 * SIZE SHEET — the one page a maker cuts from: a design's measurements per
 * size, the stitching notes, the cloth and a few reference photos.
 *
 * Built from the design (or from a production run's own SNAPSHOT of it, so a
 * sheet for a run shows what the maker was sent, not what the design was
 * edited to afterwards). PURE: no I/O here — the renderer draws exactly what
 * this returns, and the routes only gather.
 */

export type SizeSheetRow = {
  size: string
  /** One cell per column, already formatted; "" when that size has no value. */
  values: string[]
  /** Pieces of this size on the run; null on a design sheet. */
  quantity: number | null
}

export type SizeSheetModel = {
  title: string
  /** e.g. "Meridian Tailors · 2 pieces · run prod_run_…" */
  subtitle: string | null
  unit_label: string
  columns: string[]
  rows: SizeSheetRow[]
  colours: string[]
  materials: string[]
  notes: string[]
  photo_urls: string[]
  reference: string
}

export type SizeSheetSource = {
  design: {
    id?: string | null
    name?: string | null
    description?: string | null
    designer_notes?: string | null
    metadata?: Record<string, any> | null
    media_files?: unknown
    thumbnail_url?: string | null
  }
  size_sets?: Array<{ size_label?: string | null; measurements?: Record<string, unknown> | null }> | null
  /** Legacy `custom_sizes` JSON: { "32": { waist: 33.5 } } — used when there are no size sets. */
  custom_sizes?: Record<string, Record<string, unknown>> | null
  colours?: Array<{ name?: string | null }> | null
  /** One line per material, already worded (the routes know the BOM shape). */
  materials?: string[] | null
  /** A run's split: only these sizes are printed, with their piece counts. */
  planned_output?: Array<{ size_label?: string | null; quantity?: unknown }> | null
  subtitle?: string | null
  reference?: string | null
}

/**
 * Columns in the order a tailor reads a garment: top to bottom, then whatever
 * else the design recorded, in the order it was recorded.
 */
const COLUMN_ORDER = [
  "length", "chest", "bust", "shoulder", "sleeve", "armhole", "neck",
  "waist", "hip", "aasan", "rise", "thigh", "knee", "calf", "bottom", "hem",
]

export const MAX_PHOTOS = 4

/** PURE — "bottom_width" → "Bottom width". */
export const columnTitle = (key: string): string => {
  const words = String(key || "").replace(/[_-]+/g, " ").trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : ""
}

/**
 * PURE — a measurement as printed. A missing value is "", never "0": a blank
 * cell tells the tailor to ask, a zero tells them to cut nothing.
 */
export const formatMeasure = (value: unknown): string => {
  if (value === null || value === undefined || value === "") return ""
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value).trim()
  return String(Math.round(n * 100) / 100)
}

/** PURE — sizes sort as numbers when they all are, else stay as recorded. */
export const sortSizes = (labels: string[]): string[] => {
  const allNumeric = labels.length > 0 && labels.every((l) => l.trim() !== "" && Number.isFinite(Number(l)))
  return allNumeric ? [...labels].sort((a, b) => Number(a) - Number(b)) : [...labels]
}

/** PURE — designer notes as separate lines, one instruction each. */
export const splitNotes = (text: unknown, max = 12): string[] =>
  String(text ?? "")
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1)
    .slice(0, max)

/** PURE — image links from a design's media, thumbnail first, capped. */
export const photoUrls = (design: SizeSheetSource["design"], max = MAX_PHOTOS): string[] => {
  const media = Array.isArray(design?.media_files) ? (design.media_files as any[]) : []
  const urls = [
    ...media.filter((m) => m?.isThumbnail).map((m) => m?.url),
    design?.thumbnail_url,
    ...media.filter((m) => !m?.isThumbnail).map((m) => m?.url),
  ]
    .map((u) => String(u || "").trim())
    .filter((u) => /^https?:\/\//i.test(u) && /\.(jpe?g|png)(\?|$)/i.test(u))
  return [...new Set(urls)].slice(0, max)
}

export const buildSizeSheetModel = (source: SizeSheetSource): SizeSheetModel => {
  const bySize = new Map<string, Record<string, unknown>>()
  for (const set of source.size_sets || []) {
    const label = String(set?.size_label ?? "").trim()
    if (label && !bySize.has(label)) bySize.set(label, set?.measurements || {})
  }
  if (!bySize.size) {
    for (const [label, m] of Object.entries(source.custom_sizes || {})) {
      if (String(label).trim() && m && typeof m === "object") bySize.set(String(label).trim(), m)
    }
  }

  // A run prints only the sizes it makes. A size the run names but the design
  // never measured is still printed, blank, so the gap is seen before cutting.
  const planned = new Map<string, number>()
  for (const line of source.planned_output || []) {
    const label = String(line?.size_label ?? "").trim()
    const qty = Number(line?.quantity)
    if (label && Number.isFinite(qty) && qty > 0) planned.set(label, (planned.get(label) || 0) + qty)
  }
  const labels = planned.size ? sortSizes([...planned.keys()]) : sortSizes([...bySize.keys()])

  const present = new Set<string>()
  for (const label of labels) {
    for (const [key, value] of Object.entries(bySize.get(label) || {})) {
      if (formatMeasure(value) !== "") present.add(key)
    }
  }
  const keys = [
    ...COLUMN_ORDER.filter((k) => present.has(k)),
    ...[...present].filter((k) => !COLUMN_ORDER.includes(k)),
  ]

  const unit = String(source.design?.metadata?.measurement_unit || "").toLowerCase()
  const notesSay = /\binch(es)?\b/i.test(String(source.design?.designer_notes || ""))
    ? "in"
    : /\bcm\b|centimet/i.test(String(source.design?.designer_notes || ""))
      ? "cm"
      : ""
  const resolved = unit === "in" || unit === "cm" ? unit : notesSay

  const name = String(source.design?.name || "").trim() || "Design"
  return {
    title: name,
    subtitle: source.subtitle ? String(source.subtitle) : null,
    unit_label:
      resolved === "in" ? "All measurements in inches" : resolved === "cm" ? "All measurements in centimetres" : "Measurement unit not recorded: confirm before cutting",
    columns: keys.map(columnTitle),
    rows: labels.map((label) => ({
      size: label,
      values: keys.map((k) => formatMeasure((bySize.get(label) || {})[k])),
      quantity: planned.size ? planned.get(label) ?? null : null,
    })),
    colours: [...new Set((source.colours || []).map((c) => String(c?.name || "").trim()).filter(Boolean))],
    materials: (source.materials || []).map((m) => String(m || "").trim()).filter(Boolean),
    notes: [
      ...(source.design?.description ? [String(source.design.description).trim()] : []),
      ...splitNotes(source.design?.designer_notes),
    ].filter(Boolean),
    photo_urls: photoUrls(source.design),
    reference: source.reference ? String(source.reference) : source.design?.id ? `Design ${source.design.id}` : "",
  }
}

/** PURE — a file name safe for a download header. */
export const sizeSheetFileName = (title: string): string => {
  const slug = String(title || "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
  return `size-sheet-${slug || "design"}.pdf`
}
