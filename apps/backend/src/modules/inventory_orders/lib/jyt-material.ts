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
const r2 = (v: number) => Math.round(v * 100) / 100
/** Quantities are decimal metres: six places, like the consumption planner. */
export const q6 = (v: number) => Number(v.toFixed(6))

export type JytMaterialPrice = {
  cost_amount: number
  fee_amount: number
  gst_amount: number
  /** cost + fee + GST in whole rupees (PayU asks for whole rupees). */
  amount: number
}

/**
 * Price = unit cost × quantity, plus the fee on that cost, plus GST on both.
 * The three parts are kept apart so the bill can show them separately.
 */
export function priceJytMaterial(input: {
  unit_cost: number | string
  quantity: number | string
  fee_bps: number
  gst_bps: number
}): JytMaterialPrice {
  const cost = r2(num(input.unit_cost) * num(input.quantity))
  const fee = r2((cost * num(input.fee_bps)) / 10000)
  const gst = r2(((cost + fee) * num(input.gst_bps)) / 10000)
  return { cost_amount: cost, fee_amount: fee, gst_amount: gst, amount: Math.round(cost + fee + gst) }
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
  /** Null/undefined = no limit decided. */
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
export function withdrawRefusal(l: MaterialLineLike): string | null {
  if (!isLiveLine(l)) return "This material is no longer attached."
  if (num(l.consumed_quantity) > 0) return "Some of this fabric has already been cut, so it cannot be withdrawn."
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
