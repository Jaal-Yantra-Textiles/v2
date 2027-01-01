/**
 * The way a design gets made, as the server works it out
 * (GET /partners/designs/:id/plan): the steps, who does each, how long it
 * takes and where the fabric is. Nothing here adds a step or guesses a day:
 * it only turns the answer into what the board shows.
 */
import { formatMaterialQuantity } from "./design-board"
import type { BoardTile } from "./design-board"

/** null = not known. Never shown as 0. */
export type PlanDays = { min: number; max: number } | null

export type PlanStepKey =
  | "design"
  | "fabric_choose"
  | "fabric_order"
  | "fabric_weave"
  | "fabric_courier"
  | "fabric_count_in"
  | "sample_make"
  | "sample_courier"
  | "sample_check"
  | "stage_make"
  | "stage_courier"
  | "make"
  | "courier"
  | "check"

export type PlanStepState = "done" | "your_turn" | "in_progress" | "waiting" | "later" | "problem"
export type PlanAction = "choose_fabric" | "ask_sample" | "accept_price" | "pay" | "count_in" | "check_work" | "decide_sample"

export type PlanStep = {
  id: string
  key: PlanStepKey
  state: PlanStepState
  who: { kind: "you" | "maker" | "fabric_maker" | "jyt" | "courier"; name: string | null }
  days: PlanDays
  days_source: "maker_price" | "jyt_set" | "carrier" | "none"
  started_at: string | null
  done_at: string | null
  parcel: {
    state: string
    carrier: string | null
    tracking_number: string | null
    tracking_url: string | null
    /** False = the courier has not scanned it yet: nothing may be said about where it is. */
    tracking_available?: boolean
    /** The courier is not booked yet: JYT is doing that. */
    waiting_for_jyt?: boolean
  } | null
  tiles: { media_ids: string[]; material_ids: string[]; partner_ids: string[]; sizes: boolean; time: boolean }
  action: PlanAction | null
  request_id: string | null
  run_id: string | null
}

export type PlanFabric = {
  unit: string
  per_piece: number | null
  needed: number | null
  held_at_maker: number
  at_jyt: number
  at_weaver: number
  to_weave: number | null
  used: number | null
  /** Pieces the fabric already at the maker is enough for. */
  pieces_now?: number | null
  pieces_waiting?: number | null
}

export type PlanPhase = {
  key: "design" | "sample" | "full"
  pieces: number | null
  steps: PlanStep[]
  fabric: PlanFabric | null
  total_days: PlanDays
  missing: string[]
}

export type PlanPartner = { id: string; name: string; role: "fabric" | "stitching" | "other"; state: string; days: PlanDays }

export type PlanFabricOption = {
  /** The inventory item. */
  material_id: string
  title: string
  photo: string | null
  unit: string
  per_piece: number | null
  held_at_maker: number
  at_jyt: number
  pieces_now: number | null
  enough_for_sample: boolean | null
  enough_for_full: boolean | null
  chosen: boolean
}

export type DesignPlan = {
  quantity: number | null
  /** What the producer has to say before the rest can be worked out. */
  needs?: string[]
  phases: PlanPhase[]
  partners: PlanPartner[]
  fabric_options?: PlanFabricOption[]
}

/** The answer, when it is a plan with something to do in it. Anything else is "no plan": the board shows without one. */
export const readPlan = (body: unknown): DesignPlan | null => {
  const plan = ((body as any)?.plan ?? body) as DesignPlan | null | undefined
  if (!Array.isArray(plan?.phases) || !plan.phases.some((p) => p?.steps?.length)) return null
  return { ...plan, partners: plan.partners ?? [], fabric_options: plan.fabric_options ?? [] }
}

export const planSteps = (plan: DesignPlan): PlanStep[] => plan.phases.flatMap((p) => p.steps)

// ── words ──────────────────────────────────────────────────────────────────

/** The portal's `t`, called with keys put together from the answer. */
export type Say = (key: string, vars?: Record<string, unknown>) => string
const P = "partner.designs.activity"

/** "20 to 30 days", "1 day"; null when nobody has said. */
export const daysText = (days: PlanDays | undefined, t: Say): string | null => {
  if (!days) return null
  return days.min === days.max
    ? t(`${P}.days.exact`, { count: days.max })
    : t(`${P}.days.range`, { min: days.min, max: days.max })
}

/** What is still to go in a phase; null when not known. A finished phase says so, never "0 days". */
export const phaseTime = (phase: PlanPhase, t: Say): string | null => {
  if (phase.steps.length && phase.steps.every((s) => s.state === "done")) return t(`${P}.state.done`)
  const days = phase.total_days && phase.total_days.max > 0 ? daysText(phase.total_days, t) : null
  return days && t(`${P}.days.total`, { days })
}

/** A step already done has no days left to tell. */
export const stepDays = (step: Pick<PlanStep, "days" | "state">, t: Say): string | null =>
  daysText(step.days, t) ?? (step.state === "done" ? null : t(`${P}.days.unknown`))

export const stepTitle = (step: Pick<PlanStep, "key">, pieces: number | null, t: Say): string =>
  step.key === "make" && pieces ? t(`${P}.step.make_count`, { count: pieces }) : t(`${P}.step.${step.key}`)

const PARCEL_STATES = ["not_sent", "sent", "on_the_way", "out_for_delivery", "delivered_not_counted", "received", "lost"]

/**
 * Where the parcel is, in words. Nothing about the road before the courier's
 * first scan, and never "not sent yet" while JYT is still booking the courier.
 */
export const parcelWord = (parcel: PlanStep["parcel"], t: Say): string | null => {
  if (!parcel) return null
  const over = ["received", "lost"].includes(parcel.state)
  if (parcel.waiting_for_jyt && !over) return t("partner.designs.activity.parcel.waitingForJyt")
  if (parcel.tracking_number && parcel.tracking_available === false && !over) return t("partner.designs.activity.parcel.noTracking")
  return PARCEL_STATES.includes(parcel.state) ? t(`partner.designs.activity.parcel.${parcel.state}`) : null
}

/** "India Post NA123456789IN", and its link when it is a safe one. */
export const parcelNumber = (parcel: PlanStep["parcel"]): { text: string; href: string | null } | null =>
  parcel?.tracking_number
    ? {
        text: [parcel.carrier, parcel.tracking_number].filter(Boolean).join(" "),
        href: parcel.tracking_url?.startsWith("https://") ? parcel.tracking_url : null,
      }
    : null

export const whoText = (who: PlanStep["who"], t: Say): string =>
  who.kind === "you" || who.kind === "jyt" ? t(`${P}.who.${who.kind}`) : who.name || t(`${P}.who.${who.kind}`)

/** "shirt" → "shirts". The design's own word for what is made; "piece" when it has none. */
export const pieceWord = (productType: string | null | undefined, count: number, t: Say): string => {
  const one = (productType ?? "").replace(/[_-]+/g, " ").trim().toLowerCase()
  if (!one) return t(`${P}.piece`, { count })
  if (count === 1 || /[^s]s$/.test(one)) return one
  if (/scarf$/.test(one)) return one.replace(/f$/, "ves")
  if (/[^aeiou]y$/.test(one)) return one.replace(/y$/, "ies")
  return /(ss|x|z|ch|sh)$/.test(one) ? `${one}es` : `${one}s`
}

const amount = (n: number, unit: string) => formatMaterialQuantity(n, unit) ?? "0"

const makerOf = (phase: PlanPhase) => phase.steps.find((s) => s.who.kind === "maker")?.who.name
const weaverOf = (phase: PlanPhase) => phase.steps.find((s) => s.who.kind === "fabric_maker")?.who.name

/** "Needs 105 m, 12 m at Oakthread, 93 m to weave." */
export const fabricLine = (phase: PlanPhase, t: Say): string | null => {
  const f = phase.fabric
  if (!f) return null
  const at = (n: number | null, key: string, name?: string | null) =>
    n && n > 0 ? t(`${P}.fabric.${key}${name ? "_named" : ""}`, { amount: amount(n, f.unit), name }) : null
  return [
    f.needed != null ? t(`${P}.fabric.needs`, { amount: amount(f.needed, f.unit) }) : t(`${P}.fabric.needsUnknown`),
    at(f.held_at_maker, "atMaker", makerOf(phase)),
    at(f.at_jyt, "atJyt"),
    at(f.at_weaver, "atWeaver", weaverOf(phase)),
    at(f.to_weave, "toWeave"),
    at(f.used, "used"),
  ]
    .filter(Boolean)
    .join(", ")
}

/** "6 can be made now. 54 wait for weaving, 20 to 30 days." It informs; nothing is blocked. */
export const piecesLine = (phase: PlanPhase, t: Say): string | null => {
  const now = phase.fabric?.pieces_now
  const waiting = phase.fabric?.pieces_waiting
  if (now == null || waiting == null) return null
  if (waiting <= 0) return t(`${P}.pieces.enough`)
  const open = phase.steps.filter((s) => s.state !== "done")
  const weave = open.find((s) => s.key === "fabric_weave")
  const days = weave && daysText(weave.days, t)
  return [
    now > 0 ? t(`${P}.pieces.now`, { count: now }) : null,
    weave
      ? days
        ? t(`${P}.pieces.waitWeavingDays`, { count: waiting, days })
        : t(`${P}.pieces.waitWeaving`, { count: waiting })
      : t(`${P}.pieces.waitFabric`, { count: waiting }),
  ]
    .filter(Boolean)
    .join(" ")
}

/** "12 m at the maker, enough for 6 shirts". */
export const optionLine = (o: PlanFabricOption, productType: string | null | undefined, t: Say): string => {
  const parts = [
    o.held_at_maker > 0
      ? t(`${P}.option.${o.pieces_now == null ? "held" : "heldEnough"}`, {
          amount: amount(o.held_at_maker, o.unit),
          pieces: o.pieces_now == null ? "" : `${o.pieces_now} ${pieceWord(productType, o.pieces_now, t)}`,
        })
      : t(`${P}.option.none`),
    o.at_jyt > 0 ? t(`${P}.option.atJyt`, { amount: amount(o.at_jyt, o.unit) }) : null,
    o.per_piece == null ? t(`${P}.option.addMetres`) : null,
  ]
  return parts.filter(Boolean).join(" ")
}

const NEEDS = ["choose_fabric", "metres_per_piece", "quantity"] as const

/** What is not known yet in a phase, in plain words. A name we have no words for is left out, not printed. */
export const missingLine = (phase: PlanPhase, t: Say): string | null => {
  const known = new Set<string>(phase.steps.map((s) => s.key))
  const words = phase.missing.flatMap((m) =>
    (NEEDS as readonly string[]).includes(m) ? [t(`${P}.needs.${m}`)] : known.has(m) ? [t(`${P}.timeOf.${m}`)] : []
  )
  if (words.length) return t(`${P}.missing`, { list: [...new Set(words)].join(", ") })
  return phase.missing.length ? t(`${P}.missingSome`) : null
}

// ── which tiles belong to which step ───────────────────────────────────────

export const partnerTileKey = (id: string) => `partner-${id}`
export const TIME_TILE = "time"

/** The board's own tiles this step is about. */
export const tilesOfStep = (step: PlanStep, tiles: BoardTile[], partners: Array<Pick<PlanPartner, "id">>): Set<string> => {
  const { media_ids, material_ids, partner_ids, sizes, time } = step.tiles
  const out = new Set<string>()
  for (const tile of tiles) {
    const hit =
      tile.kind === "photo"
        ? !!tile.mediaId && media_ids.includes(tile.mediaId)
        : tile.kind === "more_photos"
        ? tile.mediaIds.some((id) => media_ids.includes(id))
        : tile.kind === "material"
        ? tile.ids.some((id) => material_ids.includes(id))
        : tile.kind === "sizes" && sizes
    if (hit) out.add(tile.key)
  }
  for (const p of partners) if (partner_ids.includes(p.id)) out.add(partnerTileKey(p.id))
  if (time) out.add(TIME_TILE)
  return out
}

/** The step a tile stands for: the one happening now, else the next to come, else the last that used it. */
export const stepOfTile = (key: string, steps: PlanStep[], tilesOf: Map<string, Set<string>>): string | null => {
  const mine = steps.filter((s) => tilesOf.get(s.id)?.has(key))
  const now = mine.find((s) => s.state === "your_turn" || s.state === "in_progress" || s.state === "problem")
  return (now ?? mine.find((s) => s.state !== "done") ?? mine[mine.length - 1])?.id ?? null
}

// ── the one button of an open step ─────────────────────────────────────────

export type PlanActionTarget =
  | { type: "link"; to: string }
  | { type: "pay"; responseId: string }
  | { type: "external"; href: string }
  | { type: "prices"; requestId: string }
  | { type: "decide"; requestId: string }

type ActionRequest = {
  id: string
  estimates: Array<{
    response_id: string
    state: string
    bill: { due_now: unknown; quality_check_task_id: string | null } | null
  }>
}

/** Where the step's action leads. Null when it leads nowhere yet: then there is no button. */
export const planActionTarget = (
  step: Pick<PlanStep, "action" | "request_id" | "run_id">,
  designId: string,
  requests: ActionRequest[],
  jytLines: Array<{ status: string; pay_link?: string | null }> = []
): PlanActionTarget | null => {
  const request = requests.find((r) => r.id === step.request_id)
  const accepted = request?.estimates.find((e) => e.state === "accepted")
  const run: PlanActionTarget | null = step.run_id ? { type: "link", to: `/production-runs/${step.run_id}` } : null
  switch (step.action) {
    case "ask_sample":
      return { type: "link", to: `/designs/${designId}/estimate-request` }
    case "accept_price":
      return request?.estimates.some((e) => e.state === "firm") ? { type: "prices", requestId: request.id } : null
    case "pay": {
      if (accepted?.bill?.due_now) return { type: "pay", responseId: accepted.response_id }
      const line = step.request_id ? null : jytLines.find((l) => l.status === "awaiting_payment" && l.pay_link)
      return line ? { type: "external", href: line.pay_link! } : null
    }
    case "check_work": {
      const task = accepted?.bill?.quality_check_task_id
      return task ? { type: "link", to: `/tasks/${task}` } : run
    }
    case "count_in":
      return run
    case "decide_sample":
      return request ? { type: "decide", requestId: request.id } : null
    default:
      // choose_fabric is done inside the open step itself.
      return null
  }
}

// ── the fabric chosen, kept on this device ─────────────────────────────────

const fabricKey = (designId: string) => `jyt:partner:plan-fabric:${designId}`

export const readPlanFabric = (designId: string): string | null => {
  try {
    return window.localStorage.getItem(fabricKey(designId))
  } catch {
    return null
  }
}

export const writePlanFabric = (designId: string, materialId: string | null) => {
  try {
    if (materialId) window.localStorage.setItem(fabricKey(designId), materialId)
    else window.localStorage.removeItem(fabricKey(designId))
  } catch {
    // Private mode: the choice lasts until the page is closed.
  }
}
