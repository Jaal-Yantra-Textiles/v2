/**
 * A design's way to finished pieces, as steps. PURE: facts in, steps out.
 *
 * What really happened wins over what is expected. Where nothing happened yet,
 * the steps follow from where the metres are: at the maker, at JYT, ready at
 * the weaver, or still to be woven. Days are only what somebody said: the
 * maker's price, JYT staff, or the courier. Nothing is invented.
 */
import type { FabricPlaces } from "./fabric-stock"
import type { Parcel } from "../modules/fullfilled_orders/lib/parcel"
import { q6 } from "../modules/inventory_orders/lib/jyt-material"

export type Days = { min: number; max: number } | null
export type StepKey =
  | "design" | "fabric_choose" | "fabric_order" | "fabric_weave" | "fabric_courier" | "fabric_count_in"
  | "sample_make" | "sample_courier" | "sample_check" | "stage_make" | "stage_courier" | "make" | "courier" | "check"
export type StepState = "done" | "your_turn" | "in_progress" | "waiting" | "later" | "problem"
export type StepAction = null | "choose_fabric" | "ask_sample" | "accept_price" | "pay" | "count_in" | "check_work" | "decide_sample"
export type Who = { kind: "you" | "maker" | "fabric_maker" | "jyt" | "courier"; name: string | null }

export type PlanStep = {
  id: string
  key: StepKey
  state: StepState
  who: Who
  days: Days
  days_source: "maker_price" | "jyt_set" | "carrier" | "none"
  started_at: string | null
  done_at: string | null
  parcel: null | {
    state: string
    carrier: string | null
    tracking_number: string | null
    tracking_url: string | null
    /** False: the courier has not scanned it yet, so nothing may be said about where it is. */
    tracking_available: boolean
    /** The courier is not booked yet: JYT is doing that. Not "not sent yet" by the sender. */
    waiting_for_jyt: boolean
  }
  tiles: { media_ids: string[]; material_ids: string[]; partner_ids: string[]; sizes: boolean; time: boolean }
  action: StepAction
  request_id: string | null
  run_id: string | null
}

export type PhaseFabric = {
  unit: string
  per_piece: number | null
  needed: number | null
  held_at_maker: number
  at_jyt: number
  at_weaver: number
  to_weave: number | null
  used: number | null
  pieces_now: number | null
  pieces_waiting: number | null
}

/** One maker's part of a phase. The last one hands the pieces to the producer. */
export type StageFacts = {
  request_id: string | null
  /** `asked`: no price yet. `priced`: can be accepted. `accepted`: to be paid. `paid`: the job is, or will be, with the maker. */
  request: "none" | "asked" | "priced" | "accepted" | "paid"
  maker: { id: string; name: string | null } | null
  days: Days
  run: null | {
    id: string
    status: string
    started_at: string | null
    done_at: string | null
    rework: boolean
  }
  /** Boxes to the next maker (an earlier stage) or to the producer (the last one). */
  parcels: Parcel[]
  can_count_in_by_hand: boolean
  /** Every box to the producer was lost: what they chose. `settle`: nothing yet. */
  loss: "none" | "settle" | "credit" | "replacement"
  check: { open: boolean; allowed: boolean; done_at: string | null }
  /** The producer paid for JYT's inspection: the pieces go to JYT, and our report is what they check. */
  inspection: "none" | "waiting" | "reported"
  balance_due: boolean
  media_ids: string[]
}

export type FabricFacts = {
  material_id: string
  unit: string
  per_piece: number | null
  /** What this phase can draw on now. */
  pool: FabricPlaces
  used: number | null
  weave_days: Days
  weaver: { id: string; name: string | null } | null
  /** JYT's fabric taken for this phase: paid or not, and its box to the maker. */
  line: null | { unpaid: boolean; at_maker: boolean; parcel: Parcel | null; taken_at: string | null; received_at: string | null }
  /** An order at the weaver for this phase. */
  order: null | {
    status: string
    placed_at: string | null
    parcel: Parcel | null
    counted_in: boolean
    /** The metres were ready there: nothing to weave. */
    ready: boolean
    metres: number
    /** Counted in, but JYT has not set the metres aside for this producer yet. */
    to_set_aside: boolean
  }
}

export type PhaseFacts = {
  key: "sample" | "full"
  pieces: number | null
  /** Null: this design takes no fabric from JYT. */
  fabric: FabricFacts | null
  /** Several fabrics and none chosen. */
  choose_fabric: boolean
  /** A sample made once in each of several fabrics: no single one to follow, so its way to the maker is named, not shown. */
  several_fabrics?: boolean
  /** The step that names the fabric is shown once, in the first phase. */
  show_choose: boolean
  /** Earlier makers first; at least one. */
  stages: StageFacts[]
  /** The sample is waiting for the producer's word. */
  decide: "no" | "now" | "done" | "stopped"
}

export type PlanPhase = {
  key: "design" | "sample" | "full"
  pieces: number | null
  steps: PlanStep[]
  fabric: PhaseFabric | null
  total_days: Days
  missing: string[]
}

// ─── Metres and pieces ──────────────────────────────────────────────────────

/** Whole pieces these metres make. Rounded down, after taking float dust off. */
export const piecesFrom = (metres: number, perPiece: number | null): number | null =>
  perPiece && perPiece > 0 ? Math.floor(q6(Math.max(0, metres) / perPiece)) : null

export const metresNeeded = (pieces: number | null, perPiece: number | null): number | null =>
  pieces && perPiece && perPiece > 0 ? q6(pieces * perPiece) : null

/**
 * What is left for the full order once the sample had its metres. Fabric
 * already taken for the sample goes back to JYT after it, so only free metres
 * count; the sample eats the free ones only for what it has not taken.
 */
export function poolAfterSample(free: FabricPlaces, taken: FabricPlaces, sampleNeed: number): FabricPlaces {
  let left = q6(Math.max(0, sampleNeed - taken.at_maker - taken.at_jyt - taken.at_weaver))
  const out = { ...free }
  for (const place of ["at_maker", "at_jyt", "at_weaver"] as const) {
    const take = Math.min(out[place], left)
    out[place] = q6(out[place] - take)
    left = q6(left - take)
  }
  return out
}

const jobDone = (s: StageFacts) => s.run?.status === "completed"
const jobStarted = (s: StageFacts) => jobDone(s) || s.run?.status === "in_progress"

/** The split of the metres a phase still needs, best source first. */
export function phaseFabric(p: PhaseFacts): PhaseFabric | null {
  const f = p.fabric
  if (!f) return null
  const needed = metresNeeded(p.pieces, f.per_piece)
  const making = jobStarted(p.stages[0])
  const done = jobDone(p.stages[0])
  const used = f.used ?? 0
  // An order's metres are in nobody's stock until they are counted in and set
  // aside. Woven or ready: they are not to be woven again.
  const o = making ? null : f.order
  const woven = o && (o.ready || ["Ready for Delivery", "Shipped", "Delivered", "Partial"].includes(o.status) || o.counted_in)
  const loose = o && woven && (!o.counted_in || o.to_set_aside) ? o.metres : 0
  const leftWeaver = !!o && (["Shipped", "Delivered", "Partial"].includes(o.status) || o.counted_in)
  const at_jyt = leftWeaver ? q6(f.pool.at_jyt + loose) : f.pool.at_jyt
  const at_weaver = leftWeaver ? f.pool.at_weaver : Math.max(f.pool.at_weaver, loose)
  const have = q6(f.pool.at_maker + at_jyt + at_weaver)
  // Metres already cut are in the pieces, not in the stock any more.
  const now = done && p.pieces ? p.pieces : piecesFrom(q6(f.pool.at_maker + (making ? used : 0)), f.per_piece)
  return {
    unit: f.unit,
    per_piece: f.per_piece,
    needed,
    held_at_maker: f.pool.at_maker,
    at_jyt,
    at_weaver,
    to_weave: needed === null ? null : done ? 0 : q6(Math.max(0, needed - used - have)),
    used: f.used,
    pieces_now: now,
    pieces_waiting: now === null || p.pieces === null ? null : Math.max(0, p.pieces - now),
  }
}

// ─── Steps ──────────────────────────────────────────────────────────────────

const YOU: Who = { kind: "you", name: null }
const JYT: Who = { kind: "jyt", name: "JYT" }
const boxOf = (p: Parcel | null | undefined): PlanStep["parcel"] =>
  p
    ? {
        state: p.state,
        carrier: p.carrier_name,
        tracking_number: p.tracking_number,
        tracking_url: p.tracking_link,
        // By hand or the maker's own courier: there is no tracking to wait for.
        tracking_available: !!(p.tracking_available || p.by_hand || p.own_courier),
        waiting_for_jyt: p.problem === "waiting_for_courier",
      }
    : null

function step(phase: string, key: StepKey, who: Who, over: Partial<PlanStep> = {}): PlanStep {
  return {
    id: `${phase}:${key}`,
    key,
    state: "later",
    who,
    days: null,
    days_source: "none",
    started_at: null,
    done_at: null,
    parcel: null,
    action: null,
    request_id: null,
    run_id: null,
    ...over,
    tiles: { media_ids: [], material_ids: [], partner_ids: [], sizes: false, time: false, ...(over.tiles ?? {}) },
  }
}

const moving = new Set(["sent", "on_the_way", "out_for_delivery"])
const dayMs = 86400000
/** Whole days still to go, only when the courier named a day. */
const courierDays = (p: Parcel | null | undefined, now: Date): Pick<PlanStep, "days" | "days_source"> => {
  if (!p?.expected_at || !moving.has(p.state)) return { days: null, days_source: "none" }
  const n = Math.max(0, Math.ceil((new Date(p.expected_at).getTime() - now.getTime()) / dayMs))
  return { days: { min: n, max: n }, days_source: "carrier" }
}

/** The box of fabric on its way to the maker, and its count. */
function fabricBox(p: PhaseFacts, now: Date, box: Parcel | null, state: { sent: boolean; arrived: boolean; counted: boolean; asked: boolean; unpaid?: boolean; hold?: boolean }): PlanStep[] {
  const f = p.fabric!
  const maker = p.stages[0].maker
  const tiles = { material_ids: [f.material_id], time: true } as any
  const problem = box?.problem === "returned_to_sender" || box?.problem === "courier_cancelled"
  const courier = step(p.key, "fabric_courier", box?.carrier_name ? { kind: "courier", name: box.carrier_name } : JYT, {
    tiles,
    parcel: boxOf(box),
    started_at: box?.sent_at ?? null,
    done_at: state.arrived || state.counted ? box?.delivered_at ?? box?.received_at ?? null : null,
    ...courierDays(box, now),
  })
  if (state.counted || state.arrived) courier.state = "done"
  else if (state.unpaid) Object.assign(courier, { state: "your_turn", action: "pay", who: YOU })
  else if (problem) courier.state = "problem"
  else if (state.sent) courier.state = "in_progress"
  else if (state.asked) courier.state = "waiting"
  const count = step(p.key, "fabric_count_in", state.hold ? JYT : { kind: "maker", name: maker?.name ?? null }, {
    tiles: { material_ids: [f.material_id], partner_ids: maker ? [maker.id] : [] } as any,
    state: state.counted ? "done" : state.hold ? "in_progress" : state.arrived ? "waiting" : "later",
    done_at: state.counted ? box?.received_at ?? null : null,
  })
  return [courier, count]
}

function fabricSteps(p: PhaseFacts, now: Date, split: PhaseFabric | null): PlanStep[] {
  const out: PlanStep[] = []
  const f = p.fabric
  const line = f?.line ?? null
  const heldUnpaid = !!line?.unpaid && line.at_maker
  if (p.show_choose && (f || p.choose_fabric)) {
    out.push(
      step(p.key, "fabric_choose", YOU, {
        state: p.choose_fabric || heldUnpaid ? "your_turn" : "done",
        action: p.choose_fabric ? "choose_fabric" : heldUnpaid ? "pay" : null,
        done_at: heldUnpaid ? null : line?.taken_at ?? null,
        tiles: { material_ids: f ? [f.material_id] : [] } as any,
      })
    )
  }
  if (!f) return out
  if (heldUnpaid && !p.show_choose) {
    out.push(step(p.key, "fabric_choose", YOU, { state: "your_turn", action: "pay", tiles: { material_ids: [f.material_id] } as any }))
  }
  const weaver: Who = { kind: "fabric_maker", name: f.weaver?.name ?? null }
  const weaverTiles = { material_ids: [f.material_id], partner_ids: f.weaver ? [f.weaver.id] : [], time: true } as any
  const making = jobStarted(p.stages[0])
  let open = false

  if (f.order) {
    const o = f.order
    const placed = o.status !== "Pending"
    const woven = o.ready || o.status === "Partial" || ["Ready for Delivery", "Shipped", "Delivered"].includes(o.status) || o.counted_in
    const boxState = o.parcel?.state
    const arrived = o.status === "Delivered" || o.counted_in || boxState === "delivered_not_counted"
    const hold = o.to_set_aside && !making
    out.push(
      step(p.key, "fabric_order", JYT, {
        state: placed ? "done" : "in_progress",
        started_at: o.placed_at,
        done_at: placed ? o.placed_at : null,
        tiles: { material_ids: [f.material_id] } as any,
      })
    )
    if (!o.ready) {
      out.push(
        step(p.key, "fabric_weave", weaver, {
          state: woven ? "done" : placed ? "in_progress" : "later",
          days: f.weave_days,
          days_source: f.weave_days ? "jyt_set" : "none",
          started_at: placed ? o.placed_at : null,
          tiles: weaverTiles,
        })
      )
    }
    const counted = (o.counted_in && !hold) || making
    out.push(...fabricBox(p, now, o.parcel, { sent: o.status === "Shipped" || moving.has(boxState ?? ""), arrived, counted, asked: woven, hold }))
    open = !counted
  }

  if (line && !line.at_maker) {
    const counted = !!line.received_at || making
    const box = line.parcel
    out.push(
      ...fabricBox(p, now, box, {
        sent: !!box && moving.has(box.state),
        arrived: box?.state === "delivered_not_counted",
        counted,
        asked: true,
        unpaid: line.unpaid,
      }).map((s) => (f.order ? { ...s, id: `${s.id}:jyt` } : s))
    )
    open = open || !counted
  } else if (line?.at_maker && line.parcel) {
    out.push(...fabricBox(p, now, line.parcel, { sent: true, arrived: true, counted: true, asked: true }).map((s) => (f.order ? { ...s, id: `${s.id}:jyt` } : s)))
  }

  // Nothing on its way: what the missing metres will need, by the slowest place they come from.
  if (!open && !making && split?.needed != null) {
    const short = q6(split.needed - f.pool.at_maker)
    if (short > 0) {
      const fromJyt = short <= f.pool.at_jyt
      const ready = !fromJyt && q6(short - f.pool.at_jyt) <= f.pool.at_weaver
      const asked = p.stages[0].request === "paid"
      const more: PlanStep[] = []
      if (!fromJyt) {
        more.push(step(p.key, "fabric_order", JYT, { state: asked ? "waiting" : "later", tiles: { material_ids: [f.material_id] } as any }))
        if (!ready) {
          more.push(
            step(p.key, "fabric_weave", weaver, { days: f.weave_days, days_source: f.weave_days ? "jyt_set" : "none", tiles: weaverTiles })
          )
        }
      }
      more.push(...fabricBox(p, now, null, { sent: false, arrived: false, counted: false, asked: asked && fromJyt }))
      const seen = new Set(out.map((s) => s.id))
      out.push(...more.map((s) => (seen.has(s.id) ? { ...s, id: `${s.id}:more` } : s)))
    }
  }
  return out
}

function makingStep(p: PhaseFacts, s: StageFacts, i: number, fabricReady: boolean, blocked: boolean): PlanStep {
  const last = i === p.stages.length - 1
  const key: StepKey = !last ? "stage_make" : p.key === "sample" ? "sample_make" : "make"
  const out = step(p.key, key, { kind: "maker", name: s.maker?.name ?? null }, {
    id: last ? `${p.key}:${key}` : `${p.key}:${key}:${i + 1}`,
    days: s.days,
    days_source: s.days ? "maker_price" : "none",
    request_id: s.request_id,
    run_id: s.run?.id ?? null,
    started_at: s.run?.started_at ?? null,
    done_at: jobDone(s) ? s.run?.done_at ?? null : null,
    tiles: { media_ids: s.media_ids, partner_ids: s.maker ? [s.maker.id] : [], sizes: true, time: true } as any,
  })
  if (s.run?.rework) out.state = "in_progress"
  else if (jobDone(s)) out.state = "done"
  else if (s.run?.status === "in_progress") out.state = "in_progress"
  else if (s.run?.status === "awaiting_reassignment") out.state = "problem"
  else if (blocked) out.state = "later"
  else if (s.request === "none") {
    if (p.key === "sample" && i === 0) Object.assign(out, { state: "your_turn", action: "ask_sample", who: YOU })
  } else if (s.request === "asked") out.state = "waiting"
  else if (s.request === "priced") Object.assign(out, { state: "your_turn", action: "accept_price" })
  else if (s.request === "accepted") Object.assign(out, { state: "your_turn", action: "pay" })
  else out.state = fabricReady ? "waiting" : "later"
  return out
}

function sendingStep(p: PhaseFacts, s: StageFacts, i: number, now: Date): PlanStep {
  const last = i === p.stages.length - 1
  const key: StepKey = !last ? "stage_courier" : p.key === "sample" ? "sample_courier" : "courier"
  // The box furthest behind says where the pieces are.
  const live = s.parcels.filter((b) => b.state !== "received" && b.state !== "lost")
  const box = live[0] ?? s.parcels[s.parcels.length - 1] ?? null
  const got = s.parcels.filter((b) => b.state === "received")
  const out = step(p.key, key, box?.carrier_name ? { kind: "courier", name: box.carrier_name } : { kind: "maker", name: s.maker?.name ?? null }, {
    id: last ? `${p.key}:${key}` : `${p.key}:${key}:${i + 1}`,
    parcel: boxOf(box),
    started_at: box?.sent_at ?? null,
    request_id: s.request_id,
    run_id: s.run?.id ?? null,
    tiles: { partner_ids: s.maker ? [s.maker.id] : [], time: true } as any,
    ...courierDays(box, now),
  })
  if (s.inspection === "reported") out.state = "done"
  else if (s.loss === "settle") out.state = "problem"
  else if (live.length) {
    const arrived = box!.state === "delivered_not_counted"
    out.state = box!.problem === "returned_to_sender" || box!.problem === "courier_cancelled" ? "problem"
      : box!.state === "not_sent" ? "waiting"
      : arrived || box!.by_hand ? (last && s.inspection === "none" ? "your_turn" : "waiting")
      : "in_progress"
    if (last && live.some((b) => b.can_count_in) && out.state !== "problem") out.action = "count_in"
  } else if (got.length || s.loss === "credit" || (last && p.key === "sample" && s.check.done_at)) {
    out.state = "done"
    out.done_at = got[got.length - 1]?.received_at ?? null
  } else if (last && s.can_count_in_by_hand) Object.assign(out, { state: "your_turn", action: "count_in" })
  else if (jobDone(s)) out.state = "waiting"
  return out
}

function checkStep(p: PhaseFacts, s: StageFacts): PlanStep {
  const out = step(p.key, p.key === "sample" ? "sample_check" : "check", YOU, {
    request_id: s.request_id,
    run_id: s.run?.id ?? null,
    done_at: s.check.done_at,
    tiles: { media_ids: s.media_ids, sizes: true } as any,
  })
  if (s.check.done_at) {
    if (s.balance_due) Object.assign(out, { state: "your_turn", action: "pay" })
    else if (p.decide === "now") Object.assign(out, { state: "your_turn", action: "decide_sample" })
    else out.state = "done"
  } else if (s.check.open && s.check.allowed) Object.assign(out, { state: "your_turn", action: "check_work" })
  else if (s.inspection === "waiting" && jobDone(s)) Object.assign(out, { state: "waiting", who: { kind: "jyt", name: null } })
  return out
}

/** Steps that take days. The others are somebody's act, and add none. */
const TIMED = new Set<StepKey>(["fabric_weave", "fabric_courier", "sample_make", "sample_courier", "stage_make", "stage_courier", "make", "courier"])
const COURIER = new Set<StepKey>(["fabric_courier", "sample_courier", "stage_courier", "courier"])

/**
 * Days still to go: one step after the other. An unknown courier is named and
 * left out; anything else unknown leaves no total at all.
 */
export function totalDays(steps: PlanStep[]): { total_days: Days; missing: string[] } {
  const left = steps.filter((s) => TIMED.has(s.key) && s.state !== "done")
  const missing = Array.from(new Set(left.filter((s) => !s.days).map((s) => s.key as string)))
  if (missing.some((k) => !COURIER.has(k as StepKey))) return { total_days: null, missing }
  return {
    total_days: left.reduce((t, s) => ({ min: t.min + (s.days?.min ?? 0), max: t.max + (s.days?.max ?? 0) }), { min: 0, max: 0 }),
    missing,
  }
}

export function planPhase(p: PhaseFacts, now: Date, opts: { blocked?: boolean } = {}): PlanPhase {
  const fabric = phaseFabric(p)
  const cloth = fabricSteps(p, now, fabric)
  // A job already given to the maker is no longer waiting for the phase before it.
  const blocked = !!opts.blocked && p.stages.every((s) => s.request === "none")
  if (blocked) {
    for (const s of cloth) if (s.state === "waiting") s.state = "later"
  }
  const fabricReady = cloth.every((s) => s.state === "done")
  const work = p.stages.flatMap((s, i) => {
    const before = p.stages[i - 1]
    const ready = i === 0 ? fabricReady : before.parcels.some((b) => b.state === "received")
    return [makingStep(p, s, i, ready, blocked), sendingStep(p, s, i, now)]
  })
  const steps = [...cloth, ...work, checkStep(p, p.stages[p.stages.length - 1])]
  const days = totalDays(steps)
  const missing = [...days.missing]
  if (p.choose_fabric) missing.unshift("choose_fabric")
  if (p.several_fabrics && !jobStarted(p.stages[0])) missing.unshift("fabric_courier")
  if (p.fabric && !p.fabric.per_piece) missing.unshift("metres_per_piece")
  if (p.fabric && !p.pieces) missing.unshift("quantity")
  // Without the metres nobody knows whether there is weaving in between.
  const guess = missing.some((m) => ["choose_fabric", "metres_per_piece", "quantity"].includes(m)) && !jobStarted(p.stages[0])
  return { key: p.key, pieces: p.pieces, steps, fabric, total_days: guess ? null : days.total_days, missing }
}

export const designPhase = (at: string | null, mediaIds: string[]): PlanPhase => ({
  key: "design",
  pieces: null,
  steps: [step("design", "design", YOU, { state: "done", done_at: at, tiles: { media_ids: mediaIds, sizes: true } as any })],
  fabric: null,
  total_days: { min: 0, max: 0 },
  missing: [],
})

// ─── Who is on this order ───────────────────────────────────────────────────

export type PlanPartner = { id: string; name: string; role: "fabric" | "stitching" | "other"; state: string; days: Days }

/** The fabric maker's state, read off the steps. */
export function fabricPartnerState(phases: PlanPhase[]): string {
  const steps = phases.flatMap((p) => p.steps.map((s) => ({ ...s, phase: p.key })))
  const all = (key: StepKey) => steps.filter((s) => s.key === key)
  if (all("fabric_courier").some((s) => s.state === "in_progress" || s.state === "problem")) return "fabric_sent"
  if (all("fabric_weave").some((s) => s.state === "in_progress")) return "weaving"
  if (all("fabric_order").some((s) => s.state !== "done")) {
    const sample = phases.find((p) => p.key === "sample")
    const covered = sample?.fabric?.needed != null && sample.fabric.pieces_waiting === 0
    return covered && !sample!.steps.every((s) => s.state === "done") ? "sample_fabric_ready" : "to_be_ordered"
  }
  const full = phases.find((p) => p.key === "full")
  return full?.fabric && full.fabric.pieces_waiting === 0 ? "fabric_at_maker" : "sample_fabric_ready"
}

export function makerPartnerState(s: StageFacts, last: boolean): string {
  if (s.check.done_at) return "done"
  if (s.parcels.some((b) => b.state !== "not_sent" && b.state !== "lost")) return !last && s.parcels.every((b) => b.state === "received") ? "done" : "sent"
  if (s.run && s.run.status !== "cancelled") return jobDone(s) && !s.run.rework ? "made" : s.run.status === "in_progress" ? "making" : "job_given"
  return s.request === "paid" || s.request === "accepted" ? "price_accepted" : s.request === "priced" ? "price_in" : "asked"
}
