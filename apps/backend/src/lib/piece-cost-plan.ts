/**
 * What ONE piece of a design costs its producer (founder, 2026-12-30): the
 * metres for one piece × the price of the fabric, plus the maker's price.
 * PURE; `read-piece-cost-plan.ts` reads what goes in.
 *
 * 🔴 Rules kept here:
 * - Fabrics linked to a design are often ALTERNATIVES. Only what the producer
 *   ticked counts; several unticked ones are compared, never added together.
 * - Two answers for the same work are alternatives too: one maker per kind of work.
 * - A missing figure is said, never counted as 1 or 0. Currencies are never added.
 * - JYT fabric is priced by the same functions the "Take from JYT" flow bills
 *   with. Fabric already taken or bought counts at what was really asked for it.
 */
import {
  JYT_MATERIAL_CURRENCY,
  type JytPack,
  minimumAttachQuantity,
  packsFor,
  priceJytMaterial,
  q6,
  unitCostFor,
} from "../modules/inventory_orders/lib/jyt-material"

export type PlanOffer = {
  /** `jyt`: JYT has it to take. `jyt_ask`: JYT's, none free now. `partner`: another partner sells it. `own`: the producer's own. */
  from: "jyt" | "jyt_ask" | "partner" | "own"
  seller: string | null
  unit_price: number
  currency_code: string
  available: number | null
  pack?: JytPack | null
  location_id?: string | null
  earmark_id?: string | null
}

export type PlanFabricInput = {
  inventory_item_id: string
  name: string
  photo: string | null
  unit: string | null
  /** For ONE piece, in the fabric's own unit. */
  per_piece: number | null
  /** What the producer ticked; null = not said. */
  in_piece: boolean | null
  /** Who makes the fabric. The name only. */
  made_by: string | null
  /** Already taken from JYT or bought for this design, at what was asked for it. */
  bought: { quantity: number; amount: number } | null
  offer: PlanOffer | null
}

export type PlanMakerInput = {
  response_id: string
  request_id: string
  /** The work, and which time it comes round in one chain of stages. */
  slot: string
  technique: string
  maker: { id: string; name: string | null }
  /** `estimate`: from the maker's rate card, they have not answered yet. */
  kind: "accepted" | "firm" | "estimate"
  unit_price: number
  setup_fee: number
  currency_code: string
  /** The pieces this price was given for. */
  for_quantity: number | null
  lead_time_days: number | null
  firm_until: string | Date | null
}

export type PlanMissing = {
  what: "pieces" | "fabric" | "fabric_choice" | "metres" | "price" | "maker" | "currency"
  name?: string
}

type Terms = { fee_bps: number; gst_bps: number }

const r2 = (v: number) => Math.round(v * 100) / 100
const each = (total: number, pieces: number | null) => (pieces ? r2(total / pieces) : null)
const isJyt = (o: PlanOffer) => o.from === "jyt" || o.from === "jyt_ask"

function priceOf(offer: PlanOffer, quantity: number, terms: Terms) {
  if (!isJyt(offer)) return { amount: r2(offer.unit_price * quantity), packs: 0 }
  const { unit_cost, packs } = unitCostFor({
    unit_cost: offer.unit_price,
    quantity,
    pack: offer.pack,
    available: offer.available,
  })
  return { amount: priceJytMaterial({ unit_cost, quantity, ...terms }).amount, packs }
}

/** One fabric for this many pieces. */
export function planFabric(f: PlanFabricInput, pieces: number | null, terms: Terms) {
  const perPiece = Number(f.per_piece) > 0 ? Number(f.per_piece) : null
  const needed = perPiece && pieces ? q6(perPiece * pieces) : null
  const have = f.bought ? q6(f.bought.quantity) : 0
  const rest = needed == null ? null : q6(Math.max(0, needed - have))
  const offer = f.offer && f.offer.unit_price > 0 ? f.offer : null

  let buy: {
    quantity: number
    amount: number
    /** Whole packs at the pack price; 0 = the normal price. */
    packs: number
    /** More than is needed: the smallest amount JYT hands out. */
    minimum: boolean
    in_stock: boolean
    action: "take" | "ask" | null
  } | null = null
  let whole: { packs: number; quantity: number; amount: number; per_piece: number | null; left_over: number; in_stock: boolean; saves: number } | null = null

  if (rest && offer) {
    const available = offer.available ?? 0
    const minimum = isJyt(offer)
      ? minimumAttachQuantity({ unit: f.unit, available: available > 0 ? available : Number.MAX_SAFE_INTEGER })
      : null
    const quantity = Math.max(rest, minimum ?? 0)
    const in_stock = offer.from !== "jyt_ask" && (offer.available == null || quantity <= available + 1e-9)
    buy = {
      quantity,
      ...priceOf(offer, quantity, terms),
      minimum: quantity > rest,
      in_stock,
      action: !isJyt(offer) ? null : in_stock ? "take" : "ask",
    }
    const packs = isJyt(offer) && offer.pack ? packsFor({ needed: rest, pack: offer.pack, available }) : null
    if (packs && !buy.packs) {
      // Packs JYT must first be asked for are still priced as whole packs.
      const priced = priceOf(packs.in_stock ? offer : { ...offer, available: null }, packs.quantity, terms)
      whole = {
        ...packs,
        amount: priced.amount,
        per_piece: each((f.bought?.amount ?? 0) + priced.amount, pieces),
        saves: r2(buy.amount - priced.amount),
      }
    }
  }

  const problem = !perPiece ? ("metres" as const) : rest && !buy ? ("price" as const) : null
  const amount = f.bought || buy ? r2((f.bought?.amount ?? 0) + (buy?.amount ?? 0)) : null
  return {
    inventory_item_id: f.inventory_item_id,
    name: f.name,
    photo: f.photo,
    unit: f.unit,
    made_by: f.made_by,
    per_piece: perPiece,
    needed,
    bought: f.bought,
    /** Bought beyond what the pieces need. */
    left_over: needed != null && have + (buy?.quantity ?? 0) > needed ? q6(have + (buy?.quantity ?? 0) - needed) : 0,
    offer: offer
      ? {
          from: offer.from,
          seller: offer.seller,
          unit_price: offer.unit_price,
          currency_code: offer.currency_code,
          available: offer.available,
          pack: offer.pack ?? null,
          location_id: offer.location_id ?? null,
          earmark_id: offer.earmark_id ?? null,
        }
      : null,
    buy,
    whole_packs: whole,
    problem,
    /** Null = nothing is known; with a `problem` it is only what is known so far. */
    amount,
    amount_per_piece: amount == null || problem ? null : each(amount, pieces),
    currency_code: f.bought ? JYT_MATERIAL_CURRENCY : offer?.currency_code ?? null,
  }
}

const ORDER = { accepted: 0, firm: 1, estimate: 2 }

/** One maker per kind of work: chosen here, else accepted, else the cheapest firm price, else the cheapest rate card. */
function planMakers(makers: PlanMakerInput[], pieces: number | null, chosen: string[]) {
  const cost = (m: PlanMakerInput) => m.unit_price * (pieces ?? m.for_quantity ?? 1) + m.setup_fee
  const slots = new Map<string, PlanMakerInput[]>()
  for (const m of makers) slots.set(m.slot, [...(slots.get(m.slot) ?? []), m])
  return [...slots.values()].map((all) => {
    const sorted = [...all].sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || cost(a) - cost(b))
    // Once a maker is accepted there is nothing left to compare.
    const pick = sorted[0].kind === "accepted" ? sorted[0] : sorted.find((m) => chosen.includes(m.response_id)) ?? sorted[0]
    return {
      technique: pick.technique,
      makers: (pick.kind === "accepted" ? [pick] : sorted).map((m) => ({
        response_id: m.response_id,
        request_id: m.request_id,
        maker: m.maker,
        kind: m.kind,
        counted: m === pick,
        unit_price: m.unit_price,
        setup_fee: m.setup_fee,
        currency_code: m.currency_code,
        for_quantity: m.for_quantity,
        lead_time_days: m.lead_time_days,
        firm_until: m.firm_until,
        amount: pieces ? r2(m.unit_price * pieces) : null,
      })),
    }
  })
}

export type PlanInput = {
  pieces: number | null
  fabrics: PlanFabricInput[]
  makers: PlanMakerInput[]
  chosen_makers?: string[]
  /** What the producer typed for their own work, for one piece. */
  own_work: { per_piece: number; currency_code: string } | null
} & Terms

export function pieceCostPlan(input: PlanInput) {
  const pieces = Number(input.pieces) > 0 ? Math.floor(Number(input.pieces)) || null : null
  const rows = input.fabrics.map((f) => ({ ...planFabric(f, pieces, input), said: f.in_piece }))
  // What was bought for it is in the piece unless the producer said no. A lone fabric needs no tick.
  const ticked = rows.filter((r) => r.said ?? !!r.bought)
  const counted = ticked.length ? ticked : rows.length === 1 && rows[0].said !== false ? rows : []
  const slots = planMakers(input.makers, pieces, input.chosen_makers ?? [])
  const making = slots.map((s) => s.makers.find((m) => m.counted)!)

  const sum = (fabrics: typeof rows) => {
    const missing: PlanMissing[] = []
    if (!pieces) missing.push({ what: "pieces" })
    if (!rows.length) missing.push({ what: "fabric" })
    else if (!fabrics.length) missing.push({ what: "fabric_choice" })
    for (const f of fabrics) if (f.problem) missing.push({ what: f.problem, name: f.name })
    if (!making.length && !input.own_work) missing.push({ what: "maker" })

    const setup = r2(making.reduce((s, m) => s + m.setup_fee, 0))
    const parts: Array<{ amount: number; currency: string }> = []
    for (const f of fabrics) if (f.amount != null && f.currency_code) parts.push({ amount: f.amount, currency: f.currency_code })
    if (pieces) {
      for (const m of making) parts.push({ amount: m.amount! + m.setup_fee, currency: m.currency_code })
      if (input.own_work) parts.push({ amount: r2(input.own_work.per_piece * pieces), currency: input.own_work.currency_code })
    }
    const currencies = new Set(parts.map((p) => p.currency))
    if (currencies.size > 1) missing.push({ what: "currency" })
    const total = pieces && parts.length && currencies.size === 1 ? r2(parts.reduce((s, p) => s + p.amount, 0)) : null
    return {
      setup_fees: setup,
      setup_per_piece: each(setup, pieces),
      total,
      per_piece: total == null ? null : each(total, pieces),
      currency_code: currencies.size === 1 ? parts[0].currency : null,
      /** False: the total is only what is known so far. */
      complete: !missing.length,
      missing,
    }
  }

  const totals = sum(counted)
  // Swapping is a fair question only against one fabric nothing was paid for yet.
  const comparable = !counted.length || (counted.length === 1 && !counted[0].bought)
  return {
    pieces,
    fabrics: rows.map(({ said: _said, ...r }) => {
      const isCounted = counted.some((c) => c.inventory_item_id === r.inventory_item_id)
      const alone = !isCounted && comparable && !r.problem ? sum([{ ...r, said: true }]) : null
      return {
        ...r,
        counted: isCounted,
        /** The whole piece with this fabric instead. */
        instead: alone?.total != null ? { per_piece: alone.per_piece, total: alone.total, complete: alone.complete } : null,
      }
    }),
    work: slots,
    own_work: input.own_work,
    ...totals,
  }
}

export type PieceCostPlan = ReturnType<typeof pieceCostPlan>
