import { r2, shareOf } from "./paise"

/**
 * #2990 — the rules for JYT's own material on a producer's bill. PURE, so the
 * route, the workflow, the gate and the maker's incoming check cannot disagree.
 *
 * Every number the founder may want to change is a named constant here, each
 * with an env override read by `jytMaterialConfig`.
 */

/** The supplier id the portal shows JYT under. Not a partner id. */
export const JYT_SUPPLIER_ID = "jyt"
export const JYT_SUPPLIER_NAME = "JYT"

/** JYT's fee on the material cost: 10%. Not on freight, before GST. */
export const JYT_MATERIAL_FEE_BPS = 1000
/** GST on material + fee: 5% (woven fabric). */
export const JYT_MATERIAL_GST_BPS = 500
/** An unpaid hold lapses after this many days and the stock is released. */
export const JYT_MATERIAL_HOLD_DAYS = 7
/** v1: India only. */
export const JYT_MATERIAL_CURRENCY = "inr"

/**
 * Founder 2026-12-21: "JYT owns the fabric a designer can use minimum 3 m".
 * The smallest attach of a material sold by length, in its own unit (metres).
 * Materials sold by any other unit (kg, piece, roll, yard...) have no minimum.
 */
export const JYT_MATERIAL_MIN_LENGTH = 3
/** The units the length minimum applies to. */
export const JYT_MATERIAL_LENGTH_UNITS = ["Meter"]

/**
 * The smallest quantity of this material that may be attached now, or null
 * when there is no minimum. When less than the minimum is left, the remainder
 * may be taken whole and nothing smaller.
 */
export function minimumAttachQuantity(input: { unit?: string | null; available: number }): number | null {
  if (!input.unit || !JYT_MATERIAL_LENGTH_UNITS.includes(String(input.unit))) return null
  const available = q6(Math.max(0, num(input.available)))
  return available > 0 && available < JYT_MATERIAL_MIN_LENGTH ? available : JYT_MATERIAL_MIN_LENGTH
}

/** Refuse an attach below the minimum, in plain words; null when it may go on. */
export function minimumRefusal(input: { unit?: string | null; available: number; wanted: number }): string | null {
  const min = minimumAttachQuantity(input)
  if (min === null) return null
  const wanted = q6(num(input.wanted))
  if (wanted + 1e-9 >= min) return null
  if (min < JYT_MATERIAL_MIN_LENGTH) {
    return `Only ${min} metre is left of this material, and JYT sells it whole. Take all ${min} metre, or choose another material.`
  }
  return `The smallest amount of this material you can take is ${JYT_MATERIAL_MIN_LENGTH} metre.`
}

const SHORT_UNIT: Record<string, string> = { Meter: "m", Yard: "yd", Kilogram: "kg", Gram: "g", Piece: "pc", Roll: "roll" }

/** Refuse less of a fabric than the sample it is for uses. */
export function sampleNeedRefusal(input: { needs: number; unit?: string | null }): string {
  const unit = input.unit ? ` ${SHORT_UNIT[input.unit] ?? input.unit.toLowerCase()}` : ""
  return `This sample needs ${input.needs}${unit} of this fabric. Take at least that much.`
}

export type JytMaterialConfig = { fee_bps: number; gst_bps: number; hold_days: number }

const envInt = (v: unknown, fallback: number, min: number, max: number) => {
  if (v === undefined || v === null || String(v).trim() === "") return fallback
  const x = Number(v)
  return Number.isFinite(x) && x >= min && x <= max ? Math.round(x) : fallback
}

export function jytMaterialConfig(env: Record<string, string | undefined> = process.env): JytMaterialConfig {
  return {
    fee_bps: envInt(env.JYT_MATERIAL_FEE_BPS, JYT_MATERIAL_FEE_BPS, 0, 10000),
    gst_bps: envInt(env.JYT_MATERIAL_GST_BPS, JYT_MATERIAL_GST_BPS, 0, 10000),
    hold_days: envInt(env.JYT_MATERIAL_HOLD_DAYS, JYT_MATERIAL_HOLD_DAYS, 1, 365),
  }
}

const num = (v: unknown) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}
/** Quantities are decimal metres: six places, like the consumption planner. */
export const q6 = (v: number) => Number(v.toFixed(6))

export type JytMaterialPrice = {
  cost_amount: number
  fee_amount: number
  gst_amount: number
  /** cost + fee + GST in whole rupees (PayU asks for whole rupees). */
  amount: number
}

/** Whole packs of a handwoven fabric cost less a metre. */
export type JytPack = { size: number; discount_percent: number }

export const MAX_PACK_DISCOUNT_PERCENT = 50

/** The material's pack price, or null. Fails CLOSED: a half-filled or odd one is no pack price. */
export function jytPack(raw: { pack_size?: unknown; pack_discount_percent?: unknown } | null | undefined): JytPack | null {
  const size = num(raw?.pack_size)
  const percent = num(raw?.pack_discount_percent)
  if (!(size > 0) || !(percent > 0) || percent > MAX_PACK_DISCOUNT_PERCENT) return null
  return { size: q6(size), discount_percent: percent }
}

/**
 * How many whole packs a quantity is; 0 = it is a cut length.
 *
 * Two ways to be whole: an exact number of packs of the size staff typed, or
 * EVERYTHING left where it is taken from, when that is a pack or more give or
 * take the few centimetres packs differ by (11.8 m and 12 m). Only taking it
 * all gets that room, so a length cut from a pack never does.
 */
export function wholePacks(quantity: number | string, pack: JytPack | null | undefined, available?: number | null): number {
  const wanted = q6(num(quantity))
  if (!pack || !(wanted > 0)) return 0
  const count = Math.round(wanted / pack.size)
  if (count < 1) return 0
  const off = Math.abs(wanted - count * pack.size)
  if (off < 1e-6) return count
  const takesAll = available != null && Math.abs(num(available) - wanted) < 1e-6
  // 2.5% of the length, and never more than a tenth of one pack over all of them.
  return takesAll && off <= Math.min(0.025 * count, 0.1) * pack.size + 1e-9 ? count : 0
}

/** The whole packs that cover a need; `in_stock` false = JYT has to be asked for them. */
export function packsFor(input: { needed: number; pack: JytPack; available: number }): {
  packs: number
  quantity: number
  left_over: number
  in_stock: boolean
} | null {
  const needed = q6(num(input.needed))
  if (!(needed > 0)) return null
  const available = q6(num(input.available))
  const as = (packs: number, quantity: number, in_stock: boolean) => ({ packs, quantity, left_over: q6(quantity - needed), in_stock })
  const packs = Math.ceil(q6(needed / input.pack.size) - 1e-6)
  const quantity = q6(packs * input.pack.size)
  if (quantity <= available + 1e-9) return as(packs, quantity, true)
  const all = wholePacks(available, input.pack, available)
  if (all && needed <= available + 1e-9) return as(all, available, true)
  return as(packs, quantity, false)
}

/** What one unit costs at the pack price. */
export const packUnitCost = (unitCost: number | string, pack: JytPack): number =>
  q6((num(unitCost) * (100 - pack.discount_percent)) / 100)

/**
 * The price per unit for this quantity: the pack price for whole packs, else
 * the normal one for ALL of it. The one place that decides it.
 */
export function unitCostFor(input: { unit_cost: number | string; quantity: number | string; pack?: JytPack | null; available?: number | null }) {
  const packs = wholePacks(input.quantity, input.pack, input.available)
  return { unit_cost: packs ? packUnitCost(input.unit_cost, input.pack!) : num(input.unit_cost), packs }
}

/**
 * Price = unit cost × quantity, plus the fee on that cost, plus GST on both.
 * The three parts are kept apart so the bill can show them separately. The
 * unit cost is the one from `unitCostFor`: a line already sold passes its own.
 */
export function priceJytMaterial(input: {
  unit_cost: number | string
  quantity: number | string
  fee_bps: number
  gst_bps: number
}): JytMaterialPrice {
  const cost = r2(num(input.unit_cost) * num(input.quantity))
  const fee = shareOf(cost, num(input.fee_bps))
  const gst = shareOf(cost + fee, num(input.gst_bps))
  return { cost_amount: cost, fee_amount: fee, gst_amount: gst, amount: Math.round(r2(cost + fee + gst)) }
}

/**
 * Why JYT does not offer this material, or null. Fails CLOSED: no unit cost,
 * or a cost in another currency, is not offered.
 */
export function whyNotOffered(raw: { unit_cost?: unknown; cost_currency?: unknown } | null | undefined): string | null {
  if (!raw) return "it is not a raw material"
  const cost = Number(raw.unit_cost)
  if (raw.unit_cost === null || raw.unit_cost === undefined || !Number.isFinite(cost) || cost <= 0) {
    return "it has no unit cost"
  }
  const cur = raw.cost_currency ? String(raw.cost_currency).toLowerCase() : JYT_MATERIAL_CURRENCY
  if (cur !== JYT_MATERIAL_CURRENCY) return `its cost is in ${cur.toUpperCase()}`
  return null
}

/**
 * The currency a producer is billed in. The partner's own currency; else INR
 * for an Indian partner or one with nothing recorded (every partner before
 * billing locale existed is Indian).
 */
export function producerCurrency(partner: { currency_code?: string | null; country_code?: string | null } | null | undefined): string {
  const cur = String(partner?.currency_code ?? "").trim().toLowerCase()
  if (cur) return cur
  const country = String(partner?.country_code ?? "").trim().toUpperCase()
  if (!country || country === "IN") return JYT_MATERIAL_CURRENCY
  return "other"
}

export const NOT_INR_MESSAGE =
  "JYT's materials can only be bought in INR for now. Your account is billed in another currency, so this is not available yet."

/** What is free to attach: stocked, less what is reserved, less claims won but not yet reserved. */
export function availableToAttach(input: { stocked: unknown; reserved: unknown; pending?: unknown }): number {
  return q6(Math.max(0, num(input.stocked) - num(input.reserved) - num(input.pending)))
}

/** Refuse a claim that wants more than is free. Returns the plain-words refusal, or null. */
export function claimRefusal(input: { available: number; wanted: number; unit?: string | null }): string | null {
  const wanted = num(input.wanted)
  if (!(wanted > 0)) return "Enter a quantity above zero."
  if (wanted > q6(input.available) + 1e-9) {
    const unit = input.unit ? ` ${String(input.unit).toLowerCase()}` : ""
    return input.available > 0
      ? `Only ${q6(input.available)}${unit} is available now. Lower the quantity and try again.`
      : "This material has just been taken by someone else. None is available now."
  }
  return null
}

export type OnAccountInput = {
  enabled: boolean | null | undefined
  /**
   * Staff chose "no limit" for this partner, on purpose (founder 2026-12-21:
   * "my own account is unlimited"). NOT the same as `limit` being null.
   */
  unlimited?: boolean | null
  /** Null/undefined = no limit decided (refused, unless `unlimited`). */
  limit: number | string | null | undefined
  /** What the partner already owes on account. */
  outstanding: number
  amount: number
}

/**
 * A trusted partner attaches without paying first, up to a limit staff set.
 * Returns null when the attach may go on account, else the plain-words reason.
 * Never free: the bill line is still made.
 */
export function onAccountRefusal(input: OnAccountInput): string | null {
  if (!input.enabled) return "Your account pays for materials before they are set aside."
  if (input.unlimited === true) return null
  if (input.limit === null || input.limit === undefined || String(input.limit).trim() === "") {
    return "Your account can take materials on account, but JYT has not set your limit yet. Ask JYT to set it, or pay for this material now."
  }
  const limit = num(input.limit)
  const after = r2(num(input.outstanding) + num(input.amount))
  if (after > limit) {
    const left = Math.max(0, r2(limit - num(input.outstanding)))
    return `This would take what you owe on account to ₹${after.toLocaleString("en-IN")}, over your limit of ₹${limit.toLocaleString("en-IN")}. You can take ₹${left.toLocaleString("en-IN")} more on account. Pay a bill first, or pay for this material now.`
  }
  return null
}

export type MaterialLineLike = {
  id?: string
  status: string
  terms?: string
  amount?: number | string
  quantity: number | string
  accepted_quantity?: number | string | null
  consumed_quantity?: number | string | null
  unit_cost?: number | string
  fee_bps?: number
  gst_bps?: number
  location_id?: string | null
  maker_partner_id?: string | null
  received_at?: string | Date | null
  source?: string
}

/** A line that holds stock and money: not lapsed, not withdrawn. */
export const isLiveLine = (l: { status: string }) => l.status === "awaiting_payment" || l.status === "active"

export type MaterialJobHold = "material_unpaid" | "material_not_at_maker" | null

/**
 * May the maker's job go out? Same rule as the job itself: nothing reaches the
 * maker until the producer has paid — and here, until the fabric is counted in
 * at that maker's warehouse.
 *
 * - any live line still `awaiting_payment` holds the job;
 * - a first-stage job also waits for every line meant for this maker (or for
 *   no maker yet) to be AT the maker's warehouse. A later stage (embroidery
 *   after stitching) gets pieces, not fabric, so only the money rule applies;
 * - a line sent to a different maker does not hold this one.
 */
export function materialHoldsJob(
  lines: MaterialLineLike[] | null | undefined,
  job: { maker_partner_id: string; maker_location_id: string | null; later_stage?: boolean }
): MaterialJobHold {
  const live = (lines ?? []).filter(isLiveLine)
  if (live.some((l) => l.status === "awaiting_payment")) return "material_unpaid"
  if (job.later_stage) return null
  for (const l of live) {
    if (l.maker_partner_id && l.maker_partner_id !== job.maker_partner_id) continue
    if (!job.maker_location_id || l.location_id !== job.maker_location_id) return "material_not_at_maker"
  }
  return null
}

export const MATERIAL_HOLD_MESSAGE: Record<Exclude<MaterialJobHold, null>, string> = {
  material_unpaid: "the JYT material on this design is not paid for yet",
  material_not_at_maker: "the JYT material has not been counted in at the maker's warehouse yet",
}

export type ReceiptOutcome = {
  /** What the producer is billed for: the count, never above what was attached. */
  accepted_quantity: number
  shortfall_quantity: number
  /** What the line is worth at the accepted quantity. */
  new_amount: number
  /** What comes off the bill (0 when everything arrived). */
  credit: number
}

/**
 * The maker's incoming check: short or damaged fabric lowers the producer's
 * line to what was accepted. `damaged` is counted but not accepted.
 */
export function receiptOutcome(
  line: { quantity: number | string; unit_cost: number | string; fee_bps: number; gst_bps: number; amount: number | string },
  counted: number,
  damaged = 0
): ReceiptOutcome {
  const billed = num(line.quantity)
  const good = Math.max(0, num(counted) - Math.max(0, num(damaged)))
  const accepted = q6(Math.min(billed, good))
  const shortfall = q6(Math.max(0, billed - accepted))
  if (shortfall === 0) {
    return { accepted_quantity: accepted, shortfall_quantity: 0, new_amount: Math.round(num(line.amount)), credit: 0 }
  }
  const repriced = priceJytMaterial({ unit_cost: line.unit_cost, quantity: accepted, fee_bps: line.fee_bps, gst_bps: line.gst_bps })
  const newAmount = Math.min(Math.round(num(line.amount)), repriced.amount)
  return {
    accepted_quantity: accepted,
    shortfall_quantity: shortfall,
    new_amount: newAmount,
    credit: Math.max(0, Math.round(num(line.amount)) - newAmount),
  }
}

/** What a line still holds: accepted (or attached) less what consumption took. */
export function lineHeldQuantity(l: Pick<MaterialLineLike, "quantity" | "accepted_quantity" | "consumed_quantity">): number {
  const base = l.accepted_quantity === null || l.accepted_quantity === undefined ? num(l.quantity) : num(l.accepted_quantity)
  return q6(Math.max(0, base - num(l.consumed_quantity)))
}

/**
 * Consumption came off stock: draw it down from the design's lines, oldest
 * first, so each line's hold shrinks by exactly what was cut from it.
 */
export function planHoldDrawdown(
  lines: Array<Pick<MaterialLineLike, "quantity" | "accepted_quantity" | "consumed_quantity"> & { id: string }>,
  quantity: number
): Array<{ line_id: string; take: number; consumed_after: number; held_after: number }> {
  let left = q6(Math.max(0, num(quantity)))
  const out: Array<{ line_id: string; take: number; consumed_after: number; held_after: number }> = []
  for (const l of lines) {
    if (left <= 0) break
    const held = lineHeldQuantity(l)
    if (held <= 0) continue
    const take = q6(Math.min(held, left))
    left = q6(left - take)
    out.push({ line_id: l.id, take, consumed_after: q6(num(l.consumed_quantity) + take), held_after: q6(held - take) })
  }
  return out
}

/**
 * May the producer withdraw this line? Only before any of it is cut. Once the
 * fabric is at the maker, taking it back is a transfer a person arranges.
 */
export function withdrawRefusal(
  l: MaterialLineLike & { metadata?: Record<string, any> | null },
  ctx: {
    /** Runs of this design at the line's maker that are neither completed nor cancelled. */
    open_runs_at_maker?: number
  } = {}
): string | null {
  if (!isLiveLine(l)) return "This material is no longer attached."
  if (num(l.consumed_quantity) > 0) return "Some of this fabric has already been cut, so it cannot be withdrawn."
  // JYT already gave free metres for bad fabric on this line: taking the line
  // back for its full price would keep the replacement for nothing.
  if (l.metadata?.quality_failure?.replacement_line_id || l.metadata?.quality_failure?.remedy === "replace") {
    return "JYT already replaced part of this fabric for free, so it cannot be withdrawn. Ask JYT."
  }
  // Counted in at the maker while their run is still open: the fabric is in
  // use. Same rule as a cancel (`cancelReleaseDecision`): never let go while
  // a run still wants it.
  if (l.received_at && num(ctx.open_runs_at_maker) > 0) {
    return "This fabric is at the maker and their run is still open, so it cannot be withdrawn. Ask JYT."
  }
  return null
}

/** Is an unpaid hold past its date? */
export function holdLapsed(l: { status: string; terms?: string; expires_at?: string | Date | null }, now: Date): boolean {
  if (l.status !== "awaiting_payment" || !l.expires_at) return false
  return new Date(l.expires_at).getTime() <= now.getTime()
}

/** The run a consumption log belongs to licenses a deduction at `item@location` when a live line stands there. */
export function earmarkedKeysByRun(
  runs: Array<{ id: string; design_id?: string | null; location_id?: string | null }>,
  lines: Array<{ design_id: string; inventory_item_id: string; location_id: string; status: string }>
): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {}
  for (const run of runs) {
    if (!run.design_id || !run.location_id) continue
    for (const l of lines) {
      // Only ACTIVE lines: an unpaid hold is not the producer's cloth to cut yet.
      if (l.status !== "active" || l.design_id !== run.design_id || l.location_id !== run.location_id) continue
      const keys = out[run.id] ?? new Set<string>()
      keys.add(`${l.inventory_item_id}@${l.location_id}`)
      out[run.id] = keys
    }
  }
  return out
}

// ───────────────────────── freight (founder 2026-12-21) ─────────────────────────

/** "Freight is billed half to producer": the producer's share of the actual freight. JYT absorbs the rest. */
export const JYT_FREIGHT_PRODUCER_SHARE = 0.5

/** The producer's share of an actual freight cost: no fee, rounded DOWN to the paisa (in the producer's favour). */
export function producerFreightShare(actual: number | string, share: number = JYT_FREIGHT_PRODUCER_SHARE): number {
  const paise = Math.floor(Math.round(num(actual) * 100) * share + 1e-9)
  return Math.max(0, paise) / 100
}

// ───────────────────────── leftover after the run (founder 2026-12-21) ─────────────────────────

/** Lines still owed for on the bill: live ones, and closed ones (paid for what was attached). */
export const OWED_LINE_STATUSES = ["awaiting_payment", "active", "closed"]

export type LeftoverDecision =
  | { action: "close" }
  /** Consumption is committed but not yet taken off stock: decide once it is. */
  | { action: "wait"; reason: string }
  /** Nothing logged as used: never return everything blindly. An admin looks. */
  | { action: "flag"; reason: string }

/**
 * May a finished run's JYT fabric be closed off now? Only once what was cut is
 * known: every committed log applied to stock. A run with NO consumption
 * logged for the material is flagged for an admin (unless the admin closes
 * it themselves), never returned as all "unused".
 */
export function leftoverDecision(input: { logged: number; unapplied: number; admin_confirmed?: boolean }): LeftoverDecision {
  if (input.unapplied > 0) return { action: "wait", reason: "consumption logged for this run has not come off stock yet" }
  if (input.logged === 0 && !input.admin_confirmed) {
    return { action: "flag", reason: "no consumption was logged for this material on the run" }
  }
  return { action: "close" }
}

/**
 * What really goes back to JYT: attached (or accepted) less what was cut,
 * never more than the line held, and never more than physically stands there.
 */
export function leftoverQuantity(
  line: Pick<MaterialLineLike, "quantity" | "accepted_quantity" | "consumed_quantity">,
  stockedAtLocation: number
): number {
  return q6(Math.max(0, Math.min(lineHeldQuantity(line), num(stockedAtLocation))))
}

// ───────────────────────── the design or the run is called off ─────────────────────────

export type CancelReleaseDecision =
  /** Nothing cut: take the line back (unpaid = withdrawn, paid = a credit, on account = off what is owed). */
  | { action: "release" }
  /** Some of it was cut, or logged as cut: a person decides what the producer owes. */
  | { action: "flag"; reason: string }
  /** Not ours to touch now. */
  | { action: "skip"; reason: string }

/**
 * A run was cancelled or the design was removed: may this line's hold be let
 * go by itself? Founder 2026-12-21: cancel before cutting releases the hold; a
 * paid line becomes a credit, never an automatic refund.
 *
 * - another run of the design is still open (same maker): the fabric is still
 *   wanted, leave it;
 * - anything cut (the line's own count, or a consumption log that has not come
 *   off stock yet): never released on a guess, flagged for an admin;
 * - otherwise released.
 */
export function cancelReleaseDecision(input: {
  line: Pick<MaterialLineLike, "status" | "consumed_quantity">
  /** Consumption logs for this material on the design's runs, applied or not. */
  logged: number
  /** Other runs of this design that are neither completed nor cancelled. */
  other_open_runs: number
}): CancelReleaseDecision {
  if (!isLiveLine(input.line)) return { action: "skip", reason: "the material is no longer attached" }
  if (input.other_open_runs > 0) return { action: "skip", reason: "another run of this design is still open" }
  if (num(input.line.consumed_quantity) > 0) return { action: "flag", reason: "some of this fabric was already cut" }
  if (input.logged > 0) return { action: "flag", reason: "fabric use was logged for this material" }
  return { action: "release" }
}

// ───────────────────────── part-cut fabric on cancelled work (founder 2026-12-21) ─────────────────────────

/**
 * Founder 2026-12-21: when work is cancelled and some of the JYT fabric was
 * already cut, the producer pays for the CUT metres only; the uncut rest is
 * released exactly as for an untouched cancel.
 */
export type CutSettlementDecision =
  /** What was cut is known from consumption that came off this line's stock: settle by itself. */
  | { action: "settle"; cut_quantity: number }
  /** Not known for sure: an admin states the cut metres. */
  | { action: "flag"; reason: string }

/**
 * Is what was cut known well enough to settle a cancelled line with nobody
 * looking? Only when the consumption logs and the line tell the same story:
 *
 * - the line is the producer's (paid, or on account) and some of it came off
 *   stock as cut;
 * - every log for this material on the maker's runs is committed AND off stock;
 * - what those logs took off at the line's warehouse equals what was drawn
 *   down from the design's lines there.
 *
 * Anything else stays flagged; the admin enters the cut metres.
 */
export function cutSettlementDecision(input: {
  line: Pick<MaterialLineLike, "status" | "consumed_quantity">
  /** Logs for this material on the design's runs at this maker. */
  logs: Array<{ is_committed?: boolean | null; inventory_applied_at?: unknown; inventory_applied_quantity?: unknown }>
  /** What came off ALL the design's lines of this material at this warehouse. */
  consumed_on_design: number
}): CutSettlementDecision {
  const cut = q6(num(input.line.consumed_quantity))
  if (input.line.status !== "active") {
    return { action: "flag", reason: "fabric use was logged, but this material was never paid for" }
  }
  if (!input.logs.length) {
    return { action: "flag", reason: cut > 0 ? "the cut on this line is not backed by any consumption log" : "nothing was logged as cut" }
  }
  if (input.logs.some((l) => !l.is_committed || !l.inventory_applied_at)) {
    return { action: "flag", reason: "fabric use logged for this material has not come off stock yet" }
  }
  if (!(cut > 0)) return { action: "flag", reason: "fabric use was logged, but none of it came off this line" }
  const logged = q6(input.logs.reduce((t, l) => t + Math.max(0, num(l.inventory_applied_quantity)), 0))
  if (Math.abs(logged - q6(num(input.consumed_on_design))) > 1e-6) {
    return {
      action: "flag",
      reason: `the consumption logs took ${logged} off stock, but ${q6(num(input.consumed_on_design))} came off the design's material`,
    }
  }
  return { action: "settle", cut_quantity: cut }
}

export type CutSettlementPlan =
  | { refusal: string }
  | {
      refusal: null
      /** What the producer pays for. */
      cut_quantity: number
      /** What goes back to JYT: accepted (or attached) less the cut. */
      released_quantity: number
      /** Cut the admin stated beyond what consumption already took off stock. */
      unlogged_cut_quantity: number
      /** What the line's material puts on the bill now (its amount less credits already on it). */
      old_amount: number
      /** The cut metres at the line's own unit cost, fee and GST. Never above `old_amount`. */
      new_amount: number
      credit: number
    }

/**
 * The money and the metres of settling a part-cut line. The cut metres are
 * priced with the line's own frozen unit cost, fee and GST (`priceJytMaterial`,
 * the same sum as the attach and the short count); the difference comes off
 * the bill. Never a higher bill, never more credit than is left on the line.
 * Freight is not part of `amount` and stays billed.
 *
 * `cut_quantity` 0 = nothing was cut after all: everything is released.
 */
export function planCutSettlement(input: {
  line: Pick<MaterialLineLike, "status" | "quantity" | "accepted_quantity" | "consumed_quantity" | "unit_cost" | "fee_bps" | "gst_bps" | "amount">
  cut_quantity: number
  /** Active credits already on this line (short count, bad fabric). */
  credited_so_far: number
}): CutSettlementPlan {
  const { line } = input
  if (!isLiveLine(line)) return { refusal: "This material is no longer attached, so there is nothing to settle." }
  const base = q6(line.accepted_quantity === null || line.accepted_quantity === undefined ? num(line.quantity) : num(line.accepted_quantity))
  const consumed = q6(Math.max(0, num(line.consumed_quantity)))
  const raw = Number(input.cut_quantity)
  if (!Number.isFinite(raw) || raw < 0) return { refusal: "Enter how much was cut. Enter 0 if nothing was cut." }
  const cut = q6(raw)
  if (cut + 1e-9 < consumed) {
    return { refusal: `${consumed} already came off stock as cut on this line. The cut cannot be less than that.` }
  }
  if (cut > base + 1e-9) return { refusal: `Only ${base} was accepted on this line; no more than that can have been cut.` }
  const oldAmount = Math.max(0, Math.round(num(line.amount)) - Math.round(num(input.credited_so_far)))
  const priced = priceJytMaterial({
    unit_cost: line.unit_cost ?? 0,
    quantity: cut,
    fee_bps: line.fee_bps ?? 0,
    gst_bps: line.gst_bps ?? 0,
  })
  const newAmount = Math.min(oldAmount, priced.amount)
  return {
    refusal: null,
    cut_quantity: cut,
    released_quantity: q6(Math.max(0, base - cut)),
    unlogged_cut_quantity: q6(Math.max(0, cut - consumed)),
    old_amount: oldAmount,
    new_amount: newAmount,
    credit: Math.max(0, oldAmount - newAmount),
  }
}

/** How the producer was paying when a cut line was settled: decides the words, not the sum. */
export type CutSettlementPaymentCase = "unpaid" | "paid" | "on_account"

export function cutSettlementPaymentCase(line: { status: string; terms?: string | null }, billPaid: number): CutSettlementPaymentCase {
  if (num(billPaid) > 0) return "paid"
  return line.terms === "on_account" && line.status !== "awaiting_payment" ? "on_account" : "unpaid"
}

// ───────────────────────── bad fabric after the incoming check (founder 2026-12-21) ─────────────────────────

export type QualityRemedy = "replace" | "credit"

export type QualityPlan =
  | { refusal: string }
  | { refusal: null; remedy: QualityRemedy; failed_quantity: number; credit: number; replacement_quantity: number }

/**
 * JYT's quality check found bad fabric after the maker counted it in. Either
 * ONE free replacement of the failed metres, or a credit for them in full
 * (cost + fee + GST in proportion). Never a money refund, never labour, and
 * never more credit than the line was billed, counting the short-count credit.
 */
export function planQualityFailure(input: {
  line: {
    status: string
    quantity: number | string
    accepted_quantity?: number | string | null
    unit_cost: number | string
    fee_bps: number
    gst_bps: number
    amount: number | string
    received_at?: string | Date | null
    replaces_line_id?: string | null
    quality_failure_recorded?: boolean
  }
  failed_quantity: number
  remedy: QualityRemedy
  /** Credits already on this line (short count, earlier quality), active only. */
  credited_so_far: number
}): QualityPlan {
  const { line } = input
  if (line.status !== "active" && line.status !== "closed") return { refusal: "This material is not attached and paid for (or on account), so there is nothing to check." }
  if (!line.received_at) return { refusal: "This fabric has not been counted in at the maker yet. Use the incoming check for what arrived short or damaged." }
  if (line.replaces_line_id) return { refusal: "This line is already a free replacement. A replacement is given once per original line." }
  if (line.quality_failure_recorded) return { refusal: "A quality failure is already recorded on this line. A replacement or credit is given once per line." }
  const accepted = line.accepted_quantity == null ? num(line.quantity) : num(line.accepted_quantity)
  const failed = q6(num(input.failed_quantity))
  if (!(failed > 0)) return { refusal: "Enter how much fabric failed the check." }
  if (failed > accepted + 1e-9) return { refusal: `Only ${accepted} was accepted at the maker; no more than that can fail.` }
  if (input.remedy === "replace") {
    return { refusal: null, remedy: "replace", failed_quantity: failed, credit: 0, replacement_quantity: failed }
  }
  const priced = priceJytMaterial({ unit_cost: line.unit_cost, quantity: failed, fee_bps: line.fee_bps, gst_bps: line.gst_bps })
  const room = Math.max(0, Math.round(num(line.amount)) - Math.round(num(input.credited_so_far)))
  const credit = Math.min(priced.amount, room)
  if (!(credit > 0)) return { refusal: "Everything billed on this line has already been credited." }
  return { refusal: null, remedy: "credit", failed_quantity: failed, credit, replacement_quantity: 0 }
}
