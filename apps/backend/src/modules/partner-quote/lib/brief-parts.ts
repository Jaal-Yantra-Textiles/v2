/**
 * #2608: a style made of PARTS (20 plain stoles, and 3 pieces in one custom
 * size). Which part a step or question belongs to, whether a part's colours
 * add up, and the order worked out line by line.
 *
 * Pure. A style with no shown part never comes through here.
 *
 * 🔑 A missing price is never ₹0: the line says "pending" and the totals are
 * marked incomplete. A price that IS 0 says "included".
 */
import type { ChoiceEstimate } from "./brief-view"

export type BriefPartLike = {
  id: string
  option_id: string
  title: string
  quantity: number
  /** The buyer may change the quantity, down to this. */
  min_quantity?: number | null
  size?: string | null
  hidden?: boolean | null
}

/**
 * How many pieces a part has now. The buyer's number counts only where staff
 * let it change, and never below the least staff allow, also when they raised
 * it after the buyer chose.
 */
export const partQuantity = (p: { quantity: number; min_quantity?: number | null; buyer_quantity?: number | null }): number =>
  p.min_quantity == null ? Number(p.quantity) : Math.max(Number(p.min_quantity), Number(p.buyer_quantity ?? p.quantity))

/** A stored part as everything here reads it: `quantity` is the number that counts. */
export const readPart = (p: any): BriefPartLike => ({
  id: p.id,
  option_id: p.option_id,
  title: p.title,
  quantity: partQuantity(p),
  min_quantity: p.min_quantity ?? null,
  size: p.size ?? null,
  hidden: !!p.hidden,
})

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * The styles that ask a question. Null = every style, [] = nobody.
 *
 * A part's question belongs to the part's style, and to nobody while the part
 * is hidden. The general "quantity" question is not asked on a style with
 * parts: each part has its own number of pieces.
 */
export const questionScope = (
  q: { key: string; part_id?: string | null; option_ids?: unknown },
  parts: BriefPartLike[],
  optionIds: string[]
): string[] | null => {
  if (q.part_id) {
    const part = parts.find((p) => p.id === q.part_id)
    return part && !part.hidden ? [part.option_id] : []
  }
  const only = Array.isArray(q.option_ids) && q.option_ids.length ? (q.option_ids as string[]) : null
  if (q.key === "quantity") {
    const withParts = new Set(parts.filter((p) => !p.hidden).map((p) => p.option_id))
    if (withParts.size) return (only ?? optionIds).filter((id) => !withParts.has(id))
  }
  return only
}

/**
 * The questions the buyer is asked, each with the shown styles that ask it
 * (null = every style). One nobody asks is left out. The page and the check
 * before sending both use this, so a hidden question can never block her.
 */
export const askedQuestions = <T extends { key: string; part_id?: string | null; option_ids?: unknown }>(
  questions: T[],
  parts: BriefPartLike[],
  shownOptionIds: string[]
): Array<T & { option_ids: string[] | null }> =>
  questions.flatMap((q) => {
    const scope = questionScope(q, parts, shownOptionIds)
    const option_ids = scope && scope.filter((id) => shownOptionIds.includes(id))
    return option_ids?.length === 0 ? [] : [{ ...q, option_ids }]
  })

export type PieceCount = { given: number; needed: number; ok: boolean }

/** Pieces given a colour on a question that must add up; null when it need not, or she has not answered. */
export const pieceCount = (
  q: { must_add_up?: boolean | null; answer?: unknown },
  part: { quantity: number } | null | undefined
): PieceCount | null => {
  if (!q.must_add_up || !part || !Array.isArray(q.answer) || !q.answer.length) return null
  const given = q.answer.reduce((n: number, c: any) => n + (Number(c?.quantity) || 0), 0)
  // Every colour needs its number, or "20 maroon and some navy" would pass.
  const all = q.answer.every((c: any) => Number(c?.quantity) > 0)
  return { given, needed: part.quantity, ok: all && given === part.quantity }
}

/** What is wrong with the colours of the parts she is sending, in words. */
export const colourProblems = (
  questions: Array<{ part_id?: string | null; must_add_up?: boolean | null; answer?: unknown }>,
  parts: BriefPartLike[]
): string[] =>
  questions.flatMap((q) => {
    const part = parts.find((p) => p.id === q.part_id)
    const count = pieceCount(q, part)
    if (!count || count.ok) return []
    return [
      count.given === count.needed
        ? `${part!.title}: say how many pieces for each colour`
        : `${part!.title}: the colours add up to ${count.given} of ${count.needed} pieces`,
    ]
  })

export type OrderStep = {
  id: string
  label: string
  part_id?: string | null
  per_order?: boolean
  optional?: boolean
  included?: boolean
  selected_choice_id: string | null
  choices: { id: string; estimate: ChoiceEstimate | null }[]
}

export type OrderLine = {
  step_id: string
  label: string
  /** "piece" = unit × quantity; "once" = charged one time. */
  charge: "piece" | "once"
  quantity: number
  /** pending = no price yet; included = the price is 0; left_out = an extra she has not added. */
  state: "priced" | "included" | "pending" | "left_out"
  unit_low: number | null
  unit_high: number | null
  /** One-time setup on top of the line, inside its total. */
  setup: number
  total_low: number | null
  total_high: number | null
  /** What each maker costs over the cheapest one, per unit. Null = no price yet. */
  choices: { choice_id: string; extra: number | null }[]
}

export type OrderPart = {
  part_id: string
  quantity: number
  lines: OrderLine[]
  total_low: number
  total_high: number
  complete: boolean
}

export type BriefOrder = {
  currency_code: string
  /** Pieces in every part. */
  quantity: number
  parts: OrderPart[]
  /** Steps in no part: once for the order, or for every piece in it. */
  lines: OrderLine[]
  subtotal_low: number
  subtotal_high: number
  gst_rate: number | null
  gst_low: number | null
  gst_high: number | null
  total_low: number
  total_high: number
  /** Every counted line has a price. False = the totals are "so far". */
  complete: boolean
  pending: string[]
}

const orderLine = (step: OrderStep, pieces: number, currency: string, fxRate: number): OrderLine => {
  const priced = step.choices.map((c) => ({
    id: c.id,
    e: c.estimate && c.estimate.currency_code === currency ? c.estimate : null,
  }))
  const cheapest = Math.min(...priced.flatMap((c) => (c.e ? [c.e.low] : [])))
  const choices = priced.map((c) => ({ choice_id: c.id, extra: c.e ? round2((c.e.low - cheapest) * fxRate) : null }))

  const counted = (step.selected_choice_id ? priced.filter((c) => c.id === step.selected_choice_id) : priced).flatMap((c) =>
    c.e ? [c.e] : []
  )
  const quantity = step.per_order ? 1 : pieces
  const charge: OrderLine["charge"] = step.per_order ? "once" : "piece"
  const base = { step_id: step.id, label: step.label, charge, quantity, choices }
  const leftOut = !!step.optional && !step.included
  if (!counted.length) {
    const state: OrderLine["state"] = leftOut ? "left_out" : "pending"
    return { ...base, state, unit_low: null, unit_high: null, setup: 0, total_low: null, total_high: null }
  }
  const unit_low = round2(Math.min(...counted.map((e) => e.low)) * fxRate)
  const unit_high = round2(Math.max(...counted.map((e) => e.high)) * fxRate)
  const setup = round2(Math.max(0, ...counted.map((e) => e.setup_fee ?? 0)) * fxRate)
  return {
    ...base,
    state: leftOut ? "left_out" : unit_high === 0 && setup === 0 ? "included" : "priced",
    unit_low,
    unit_high,
    setup,
    total_low: round2(unit_low * quantity + setup),
    total_high: round2(unit_high * quantity + setup),
  }
}

const sum = (lines: OrderLine[], k: "total_low" | "total_high") =>
  round2(lines.filter((l) => l.state === "priced").reduce((n, l) => n + (l[k] ?? 0), 0))

/**
 * The whole order of one style: a total per part, then what belongs to no
 * part, then GST on the subtotal. `steps` and `parts` are the shown ones only.
 * Money is converted per unit, so every line still adds up in the buyer's
 * currency.
 */
export const buildBriefOrder = (
  steps: OrderStep[],
  parts: BriefPartLike[],
  opts: { currency: string; display?: string; fxRate?: number; gstRate?: number | null }
): BriefOrder => {
  const currency = opts.currency.toLowerCase()
  const fx = opts.fxRate ?? 1
  const quantity = parts.reduce((n, p) => n + p.quantity, 0)
  const pending: string[] = []

  const orderParts = parts.map((p) => {
    const lines = steps.filter((s) => s.part_id === p.id).map((s) => orderLine(s, p.quantity, currency, fx))
    const missing = lines.filter((l) => l.state === "pending")
    // A part nobody has put a step in has no price at all; that is not ₹0.
    const empty = !lines.some((l) => l.state !== "left_out")
    pending.push(...missing.map((l) => `${p.title}: ${l.label}`), ...(empty ? [p.title] : []))
    return {
      part_id: p.id,
      quantity: p.quantity,
      lines,
      total_low: sum(lines, "total_low"),
      total_high: sum(lines, "total_high"),
      complete: !missing.length && !empty,
    }
  })
  const lines = steps.filter((s) => !s.part_id).map((s) => orderLine(s, quantity, currency, fx))
  pending.push(...lines.filter((l) => l.state === "pending").map((l) => l.label))

  const add = (k: "total_low" | "total_high") => round2(orderParts.reduce((n, p) => n + p[k], 0) + sum(lines, k))
  const subtotal_low = add("total_low")
  const subtotal_high = add("total_high")
  const gst_rate = opts.gstRate != null && opts.gstRate > 0 ? opts.gstRate : null
  const gst_low = gst_rate ? round2((subtotal_low * gst_rate) / 100) : null
  const gst_high = gst_rate ? round2((subtotal_high * gst_rate) / 100) : null
  return {
    currency_code: (opts.display ?? currency).toLowerCase(),
    quantity,
    parts: orderParts,
    lines,
    subtotal_low,
    subtotal_high,
    gst_rate,
    gst_low,
    gst_high,
    total_low: round2(subtotal_low + (gst_low ?? 0)),
    total_high: round2(subtotal_high + (gst_high ?? 0)),
    complete: !pending.length,
    pending,
  }
}

/**
 * The same order in the shape every other reader of an estimate knows (the
 * CRM, the admin table, an older shop page). `per_piece` spans the parts, and
 * the totals are before GST, as an estimate's always are.
 */
export const estimateFromOrder = (order: BriefOrder) => {
  const counted = (ls: OrderLine[]) => ls.filter((l) => l.state === "priced")
  const all = [...order.parts.flatMap((p) => counted(p.lines)), ...counted(order.lines)]
  const once = all.filter((l) => l.charge === "once")
  const perPiece = (ls: OrderLine[], k: "unit_low" | "unit_high") =>
    counted(ls).filter((l) => l.charge === "piece").reduce((n, l) => n + (l[k] ?? 0), 0)
  const each = (k: "unit_low" | "unit_high") => order.parts.map((p) => round2(perPiece(p.lines, k) + perPiece(order.lines, k)))
  return {
    currency_code: order.currency_code,
    per_piece_low: Math.min(...each("unit_low")),
    per_piece_high: Math.max(...each("unit_high")),
    setup_total: round2(all.reduce((n, l) => n + l.setup, 0)),
    once_low: round2(once.reduce((n, l) => n + (l.unit_low ?? 0), 0)),
    once_high: round2(once.reduce((n, l) => n + (l.unit_high ?? 0), 0)),
    once_steps: once.map((l) => l.label),
    total_low: order.subtotal_low,
    total_high: order.subtotal_high,
    quantity: order.quantity,
    pending_steps: order.pending,
    complete: order.complete,
  }
}
