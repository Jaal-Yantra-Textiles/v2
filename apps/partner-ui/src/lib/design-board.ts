/**
 * #2947 — the partner's own design as a board.
 *
 * Which tiles go on the board, in what order and at what size, worked out
 * from the design's REAL data. A tile exists only when there is something to
 * show: no colours on the design means no colours tile, never a made-up one.
 * The one exception is "add a reference photo", because a board with no
 * picture on it is the thing the founder's dogfood ran into (#2956: requests
 * went out with no photo).
 *
 * Pure, so the rules are tested without React.
 */

import { firstMediaUrl } from "./first-media-url"

export type BoardView = "board" | "list"

const VIEW_KEY = "jyt:partner:design-page-view"

type StorageLike = Pick<Storage, "getItem" | "setItem">

/** The owner's last choice. The board is the default; anything unreadable is the board. */
export const readBoardView = (storage: StorageLike | null | undefined): BoardView => {
  try {
    return storage?.getItem(VIEW_KEY) === "list" ? "list" : "board"
  } catch {
    return "board"
  }
}

export const writeBoardView = (storage: StorageLike | null | undefined, view: BoardView) => {
  try {
    storage?.setItem(VIEW_KEY, view)
  } catch {
    // Private mode / storage full: the choice simply does not stick.
  }
}

/** How many photos get a tile of their own before "+N more". */
export const MAX_PHOTO_TILES = 4
/** How many materials get a tile of their own. */
export const MAX_MATERIAL_TILES = 6

export type BoardSize = { label: string; measurements: string | null }
export type BoardColour = { name: string; value: string }

export type BoardTile = { key: string } & (
  | { kind: "photo"; url: string; index: number; hero: boolean }
  | { kind: "more_photos"; count: number }
  | { kind: "add_photo" }
  | {
      kind: "material"
      name: string
      /** "7.8 m" — null when no quantity is planned. */
      quantity: string | null
      /** True only when a live JYT material line on this design carries the same name. */
      fromJyt: boolean
      photoUrl: string | null
      /** JYT's price for this fabric, before its fee and GST. Null when JYT is not offering it. */
      price: { amount: number; currency: string; unit: string } | null
    }
  | { kind: "more_materials"; count: number }
  | { kind: "colours"; colours: BoardColour[] }
  | { kind: "sizes"; sizes: BoardSize[] }
  | { kind: "notes"; text: string }
  | { kind: "moodboard"; started: boolean; frames: number; elements: number }
)

type BoardRawMaterial = { name?: string | null; unit_of_measure?: string | null; media?: unknown }

export type BoardMaterialLine = {
  id: string
  inventory_item_id?: string | null
  planned_quantity?: number | null
  inventory_item?: {
    title?: string | null
    thumbnail?: string | null
    /** The server sends ONE object (a 1:1 link); a list is read too. */
    raw_materials?: BoardRawMaterial | BoardRawMaterial[] | null
  } | null
}

/**
 * The fabric behind a design's material line. Reading `raw_materials[0]` found
 * nothing on the object the server really sends, so photos, units and the
 * fabric's own name were all missing.
 */
export const lineRawMaterial = (line: Pick<BoardMaterialLine, "inventory_item">): BoardRawMaterial | null => {
  const raw = line.inventory_item?.raw_materials
  return (Array.isArray(raw) ? raw[0] : raw) ?? null
}

export type BoardJytOffer = { id: string; unit_price: number; currency_code?: string | null; unit: string | null }

export type BoardJytLine = { title: string | null; status: string }

export type BoardInput = {
  photos: Array<{ id?: string | null; url?: string | null } | null | undefined>
  materials: BoardMaterialLine[]
  jytLines?: BoardJytLine[]
  /** What JYT offers this producer now, for the price on a fabric tile. */
  jytOffers?: BoardJytOffer[]
  colours: BoardColour[]
  sizes: Array<{ label: string; measurements?: unknown }>
  description?: string | null
  /** Designer notes: TipTap JSON (object or string) or plain text. */
  notes?: unknown
  moodboard: { hasContent: boolean; frameCount: number; elementCount: number }
}

const UNIT: Record<string, string> = {
  meter: "m",
  metre: "m",
  yard: "yd",
  kilogram: "kg",
  gram: "g",
  piece: "pc",
  roll: "roll",
}

const trimNumber = (n: number) => String(Math.round(n * 1000) / 1000)

/** "7.8 m", "2 kg", "3" — null when there is no planned quantity. */
export const formatMaterialQuantity = (quantity: unknown, unit?: string | null): string | null => {
  const n = Number(quantity)
  if (quantity == null || quantity === "" || !Number.isFinite(n) || n <= 0) return null
  const u = unit ? UNIT[unit.trim().toLowerCase()] ?? unit.trim().toLowerCase() : ""
  return `${trimNumber(n)} ${u}`.trim()
}

/** `{ chest: 96, length: 62 }` → "chest 96, length 62". Anything else that is text stays as it is. */
export const formatMeasurements = (measurements: unknown): string | null => {
  if (measurements == null) return null
  if (typeof measurements === "string" || typeof measurements === "number") {
    const s = String(measurements).trim()
    return s || null
  }
  if (typeof measurements !== "object" || Array.isArray(measurements)) return null
  const parts = Object.entries(measurements as Record<string, unknown>)
    .filter(([, v]) => v != null && v !== "" && typeof v !== "object")
    .map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`)
  return parts.length ? parts.join(", ") : null
}

/**
 * Designer notes as plain text. They are stored as TipTap JSON (an object, or
 * the same thing as a string) or as plain text; the board shows the words.
 */
export const notesToPlainText = (input: unknown): string => {
  let doc: unknown = input
  if (typeof input === "string") {
    const trimmed = input.trim()
    if (!trimmed) return ""
    if (!trimmed.startsWith("{")) return trimmed
    try {
      doc = JSON.parse(trimmed)
    } catch {
      return trimmed
    }
  }
  if (!doc || typeof doc !== "object") return ""
  const blocks: string[] = []
  const walk = (node: any): string => {
    if (!node || typeof node !== "object") return ""
    if (node.type === "text") return typeof node.text === "string" ? node.text : ""
    if (node.type === "hardBreak") return "\n"
    return Array.isArray(node.content) ? node.content.map(walk).join("") : ""
  }
  const collect = (node: any) => {
    if (!node || typeof node !== "object") return
    const kids: any[] = Array.isArray(node.content) ? node.content : []
    const isLeafBlock = kids.length > 0 && kids.every((k) => k?.type === "text" || k?.type === "hardBreak")
    if (isLeafBlock) {
      const text = walk(node).trim()
      if (text) blocks.push(text)
      return
    }
    kids.forEach(collect)
  }
  collect(doc)
  return blocks.join("\n")
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase()

/**
 * The tiles, in board order:
 *   the first photo (large) or "add a reference photo" → materials → the other
 *   photos → "+N more" → colours → sizes → the note → the moodboard.
 * The order follows the data, so the board looks the same every time
 * it is opened.
 */
export const boardTiles = (input: BoardInput): BoardTile[] => {
  const tiles: BoardTile[] = []

  const photos = (input.photos ?? []).filter((p): p is { id?: string | null; url: string } => !!p?.url)
  const shown = photos.slice(0, MAX_PHOTO_TILES)
  if (shown.length) {
    tiles.push({ kind: "photo", key: `photo-${shown[0].id ?? 0}`, url: shown[0].url, index: 0, hero: true })
  } else {
    tiles.push({ kind: "add_photo", key: "add-photo" })
  }

  const liveJyt = new Set(
    (input.jytLines ?? [])
      .filter((l) => l.status !== "cancelled" && l.status !== "lapsed")
      .map((l) => norm(l.title))
      .filter(Boolean)
  )
  const materials = input.materials ?? []
  for (const line of materials.slice(0, MAX_MATERIAL_TILES)) {
    const raw = lineRawMaterial(line)
    const itemId = line.inventory_item_id ?? line.id
    const offer = input.jytOffers?.find((o) => o.id === itemId && Number(o.unit_price) > 0)
    const title = line.inventory_item?.title
    const name = (raw?.name || title || "").trim()
    if (!name) continue
    tiles.push({
      kind: "material",
      key: `material-${line.id}`,
      name,
      quantity: formatMaterialQuantity(line.planned_quantity, raw?.unit_of_measure),
      fromJyt: liveJyt.has(norm(title)) || liveJyt.has(norm(raw?.name)),
      photoUrl: firstMediaUrl(raw?.media) ?? firstMediaUrl(line.inventory_item?.thumbnail) ?? null,
      price: offer
        ? {
            amount: Number(offer.unit_price),
            currency: offer.currency_code || "inr",
            unit: (offer.unit && UNIT[offer.unit.trim().toLowerCase()]) || offer.unit?.trim().toLowerCase() || "unit",
          }
        : null,
    })
  }
  if (materials.length > MAX_MATERIAL_TILES) {
    tiles.push({ kind: "more_materials", key: "more-materials", count: materials.length - MAX_MATERIAL_TILES })
  }

  shown.slice(1).forEach((p, i) =>
    tiles.push({ kind: "photo", key: `photo-${p.id ?? i + 1}`, url: p.url, index: i + 1, hero: false })
  )
  if (photos.length > shown.length) {
    tiles.push({ kind: "more_photos", key: "more-photos", count: photos.length - shown.length })
  }

  if (input.colours?.length) tiles.push({ kind: "colours", key: "colours", colours: input.colours.slice(0, 6) })

  const sizes = (input.sizes ?? [])
    .filter((s) => !!s?.label)
    .map((s) => ({ label: String(s.label), measurements: formatMeasurements(s.measurements) }))
  if (sizes.length) tiles.push({ kind: "sizes", key: "sizes", sizes })

  const text = [(input.description ?? "").trim(), notesToPlainText(input.notes)].filter(Boolean).join("\n\n")
  if (text) tiles.push({ kind: "notes", key: "notes", text })

  tiles.push({
    kind: "moodboard",
    key: "moodboard",
    started: !!input.moodboard?.hasContent,
    frames: input.moodboard?.frameCount ?? 0,
    elements: input.moodboard?.elementCount ?? 0,
  })

  return tiles
}

/** "₹6,000" for rupees; "USD 120" otherwise. */
export const boardMoney = (value: number | null | undefined, currency?: string | null): string => {
  if (value == null || !Number.isFinite(Number(value))) return "—"
  const ccy = (currency || "inr").toLowerCase()
  const n = Number(value)
  return ccy === "inr" ? `₹${n.toLocaleString("en-IN")}` : `${ccy.toUpperCase()} ${n.toLocaleString("en-US")}`
}

/** Share of the bill that is paid, 0–100, for the paid bar. */
export const paidPercent = (paid: number | null | undefined, total: number | null | undefined): number => {
  const t = Number(total)
  if (!Number.isFinite(t) || t <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((Number(paid ?? 0) / t) * 100)))
}

/** `hand_embroidery` → "Hand embroidery". */
export const workName = (technique: string | null | undefined): string => {
  const s = (technique ?? "").replace(/_/g, " ").trim()
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : ""
}

/** Tiles of words, each as tall as what it says. */
const FACTS = new Set<BoardTile["kind"]>(["colours", "sizes", "notes", "moodboard"])

/**
 * The board has two parts: the pictures, all the same size on a grid, and under
 * them the design's facts. Pictures never wait on, or move for, a long note.
 */
export const boardRegions = (tiles: BoardTile[]): { pictures: BoardTile[]; facts: BoardTile[] } => ({
  pictures: tiles.filter((t) => !FACTS.has(t.kind)),
  facts: tiles.filter((t) => FACTS.has(t.kind)),
})

type QuoteEstimate = {
  state: string
  total: number | null
  quantity: number | null
  currency_code: string
}
type QuoteRequest = { facets: { materials?: Array<{ source?: string }> | null }; estimates: QuoteEstimate[] }

export type BoardQuotes<S, E> = {
  stage: S
  quotes: E[]
  /** The lowest of several prices for the same number of pieces. Null when they cannot be compared. */
  lowest: number | null
  /** Makers asked who have not answered. */
  waiting: number
  /** Whether the maker's price holds the fabric, from where the producer said it comes from. Null = they did not say. */
  fabric: "included" | "not_included" | null
}

/** The prices a producer can choose from now, per stage. A stage with none, or with a maker chosen, is left out. */
export const boardQuotes = <S extends { request: QuoteRequest }>(
  stages: S[]
): BoardQuotes<S, S["request"]["estimates"][number]>[] =>
  stages.flatMap((stage) => {
    const { estimates, facets } = stage.request
    if (estimates.some((e) => e.state === "accepted")) return []
    const quotes = estimates.filter((e) => e.state === "firm" && e.total != null)
    if (!quotes.length) return []
    const alike = quotes.every((q) => q.quantity === quotes[0].quantity && q.currency_code === quotes[0].currency_code)
    const sources = (facets.materials ?? []).map((m) => m.source)
    return [
      {
        stage,
        quotes,
        lowest: quotes.length > 1 && alike ? Math.min(...quotes.map((q) => Number(q.total))) : null,
        waiting: estimates.filter((e) => e.state === "awaiting").length,
        fabric:
          !sources.length || sources.some((s) => !s)
            ? null
            : sources.every((s) => s === "maker")
            ? "included"
            : sources.some((s) => s === "maker")
            ? null
            : "not_included",
      },
    ]
  })
