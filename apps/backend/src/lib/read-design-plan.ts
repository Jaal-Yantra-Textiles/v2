/**
 * The facts behind a design's plan (`design-plan.ts` turns them into steps).
 * Reads only. Every list is read once, however many requests, boxes or fabrics
 * the design has.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import designInventoryOrderLink from "../links/design-inventory-order"
import DesignInventoryLink from "../links/design-inventory-link"
import { CONSUMPTION_LOG_MODULE } from "../modules/consumption_log"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { type Parcel, readParcel } from "../modules/fullfilled_orders/lib/parcel"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { q6 } from "../modules/inventory_orders/lib/jyt-material"
import {
  type Days,
  type FabricFacts,
  type PhaseFacts,
  type PlanPartner,
  type PlanPhase,
  type StageFacts,
  designPhase,
  fabricPartnerState,
  makerPartnerState,
  metresNeeded,
  piecesFrom,
  planPhase,
  poolAfterSample,
} from "./design-plan"
import { type FabricItem, type FabricPlaces, type FabricStock, allMetres, readFabricStock } from "./fabric-stock"
import { assertMakerForDesignFabric } from "./jyt-materials"
import { metresAfterTakeBack } from "./jyt-material-metres"
import { listEstimateRequests } from "./producer-estimate-requests"
import { partnerOwnLocationIds } from "./producer-run-access"
import { readRunParcels, readTransferParcels } from "./producer-parcels"
import { carrierDisplayName } from "./public-tracking"
import { resolveCoreLocationIds } from "../workflows/consumption-logs/lib/apply-to-inventory"
import { resolveInventoryOrderDestination } from "../workflows/inventory_orders/lib/order-destination"

type EstimateRequest = Awaited<ReturnType<typeof listEstimateRequests>>[number]
type Estimate = EstimateRequest["estimates"][number]

export type DesignPlanQuery = {
  quantity?: number
  material_id?: string
  maker_id?: string
  per_piece?: number
}

/** Fabric is sold by length; buttons and thread are not planned here. */
const FABRIC_UNITS = new Set(["Meter", "Yard"])

const iso = (v: Date | string | null | undefined): string | null => (v ? new Date(v).toISOString() : null)
const rmsOf = (item: any): any[] => [item?.raw_materials].flat().filter(Boolean)

// ─── The producer's requests, as stages ─────────────────────────────────────

const acceptedOf = (r: EstimateRequest): Estimate | null => r.estimates.find((e) => e.accepted_at) ?? null

/** The live chain of one purpose, first maker first. One already accepted beats a newer ask. */
export function liveChain<T extends { id: string; purpose: string; cancelled_at: any; after_request_id: string | null; estimates: Array<{ accepted_at: any }> }>(
  requests: T[],
  purpose: "sample" | "production"
): T[] {
  const live = requests.filter((r) => r.purpose === purpose && !r.cancelled_at)
  const tails = live.filter((r) => !live.some((o) => o.after_request_id === r.id))
  const tail = tails.find((r) => r.estimates.some((e) => e.accepted_at)) ?? tails[0]
  const chain: T[] = []
  for (let at: T | undefined = tail; at && !chain.includes(at); at = live.find((r) => r.id === at!.after_request_id)) chain.unshift(at)
  return chain
}

const daysOf = (values: Array<number | null | undefined>): Days => {
  const known = values.filter((v): v is number => Number(v) > 0)
  return known.length ? { min: Math.min(...known), max: Math.max(...known) } : null
}

type Losses = Map<string, any[]>

function stageOf(r: EstimateRequest, last: boolean, losses: Losses, replaced: Map<string, Parcel[]>): StageFacts {
  const took = acceptedOf(r)
  const priced = r.estimates.filter((e) => e.state === "firm")
  const only = r.estimates.length === 1 ? r.estimates[0] : null
  const job = took?.job && took.job.maker_run_status !== "cancelled" ? took.job : null
  const bill = took?.bill ?? null
  const all = job?.delivery?.parcels ?? []
  const own = all.filter((p) => (p.to === "next_stage") !== last)
  const lost = job ? losses.get(job.maker_run_id) ?? [] : []
  const allLost = own.length > 0 && own.every((p) => p.state === "lost")
  const loss: StageFacts["loss"] = !allLost ? "none"
    : lost.some((l) => l.producer_choice === "replacement") ? "replacement"
    : lost.length && lost.every((l) => l.producer_choice === "credit") ? "credit"
    : "settle"
  const parcels = loss === "replacement" ? [...own, ...(replaced.get(job!.maker_run_id) ?? [])] : own
  const here = parcels.some((p) => p.state === "received") && !parcels.some((p) => p.state !== "received" && p.state !== "lost")
  const stateName = (took?.maker ?? only?.maker) ?? null
  return {
    request_id: r.id,
    request: took ? (job || Number(bill?.paid ?? 0) > 0 || bill?.status === "paid" ? "paid" : "accepted") : priced.length ? "priced" : "asked",
    maker: stateName,
    days: daysOf((took ? [took] : priced).map((e) => e.lead_time_days)),
    run: job && {
      id: job.maker_run_id,
      status: job.maker_run_status,
      started_at: iso(job.started_at),
      done_at: iso(job.completed_at),
      rework: bill?.job_state === "rework",
    },
    parcels,
    can_count_in_by_hand: !!job?.delivery?.can_count_in_by_hand,
    loss,
    check: {
      open: !!bill?.quality_check_task_id && bill.job_state === "awaiting_check",
      allowed: r.purpose !== "sample" || here || loss === "credit" || !!bill?.inspection,
      done_at: iso(bill?.quality_checked_at),
    },
    inspection: !bill?.inspection ? "none" : bill.inspection.inspected_at && !bill.inspection.waiting_since && bill.job_state !== "rework" ? "reported" : "waiting",
    balance_due: !!bill?.quality_checked_at && Number(bill.due_now?.amount ?? 0) > 0,
    media_ids: (r.reference_media_ids ?? []) as string[],
  }
}

/** Made in the maker's own fabric and nothing of JYT's: no JYT fabric to choose, order or send. */
const inMakersFabric = (chain: EstimateRequest[]): boolean => {
  const first = chain[0]
  if (!first || !(acceptedOf(first)?.bill?.own_fabric || first.estimates.some((e) => e.maker_fabric?.required))) return false
  const jyt = (((first.facets as any)?.materials ?? []) as any[]).filter((m) => m.source === "jyt")
  return first.fabric_mode === "pick_one" || jyt.length <= 1
}

const emptyStage = (over: Partial<StageFacts> = {}): StageFacts => ({
  request_id: null, request: "none", maker: null, days: null, run: null, parcels: [], can_count_in_by_hand: false, loss: "none",
  check: { open: false, allowed: false, done_at: null }, inspection: "none", balance_due: false, media_ids: [], ...over,
})

/** The full order before it is asked for: the same makers, at the days they gave for it. */
const expectedFull = (sample: EstimateRequest[]): StageFacts[] =>
  sample.length
    ? sample.map((r) => {
        const took = acceptedOf(r)
        const only = r.estimates.length === 1 ? r.estimates[0] : null
        return emptyStage({
          maker: (took ?? only)?.maker ?? null,
          days: daysOf((took ? [took] : r.estimates.filter((e) => e.state === "firm")).map((e) => e.full_order?.lead_time_days)),
        })
      })
    : [emptyStage()]

// ─── The fabrics to choose from ─────────────────────────────────────────────

type Option = FabricItem & { title: string; photo: string | null; unit: string; per_piece: number | null }

async function readOptions(container: any, designId: string, producerId: string, requests: EstimateRequest[]): Promise<Option[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: DesignInventoryLink.entryPoint,
    fields: ["inventory_item_id", "planned_quantity"],
    filters: { design_id: designId },
  })
  const asked = requests.filter((r) => !r.cancelled_at).flatMap((r) => ((r.facets as any)?.materials ?? []) as any[])
  const notJyt = new Set(asked.filter((m) => m.source !== "jyt").map((m) => m.inventory_item_id).filter(Boolean))
  const perPiece = new Map<string, number | null>()
  for (const m of asked) {
    if (m.source === "jyt" && m.inventory_item_id && !perPiece.has(m.inventory_item_id)) perPiece.set(m.inventory_item_id, Number(m.metres_per_piece) || null)
  }
  for (const l of (links ?? []) as any[]) {
    const n = Number(l.planned_quantity)
    if (n > 0 || !perPiece.has(l.inventory_item_id)) perPiece.set(l.inventory_item_id, n > 0 ? n : null)
  }
  const ids = [...perPiece.keys()].filter((id) => !notJyt.has(id))
  if (!ids.length) return []
  const own = await partnerOwnLocationIds(container, producerId)
  const [{ data: items }, { data: mine }, old] = await Promise.all([
    query.graph({
      entity: "inventory_item",
      fields: ["id", "title", "thumbnail", "raw_materials.id", "raw_materials.name", "raw_materials.unit_of_measure", "raw_materials.media"],
      filters: { id: ids },
    }),
    own.length
      ? query.graph({ entity: "inventory_level", fields: ["inventory_item_id"], filters: { inventory_item_id: ids, location_id: own } })
      : { data: [] },
    // Fabric taken by the old code put its total into the figure for one piece.
    (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillMaterials(
      { design_id: designId, inventory_item_id: ids, status: ["awaiting_payment", "active"], planned_total_added: null },
      { take: null }
    ),
  ])
  const theirs = new Set((mine as any[]).map((l) => l.inventory_item_id))
  return ((items ?? []) as any[])
    .filter((i) => !theirs.has(i.id) && FABRIC_UNITS.has(rmsOf(i)[0]?.unit_of_measure))
    .map((i): Option => {
      const rm = rmsOf(i)[0]
      const files: unknown[] = Array.isArray(rm.media?.files) ? rm.media.files : []
      return {
        inventory_item_id: i.id,
        raw_material_ids: rmsOf(i).map((r) => r.id),
        title: String(i.title ?? rm.name ?? i.id),
        photo: [i.thumbnail, ...files].find((u): u is string => typeof u === "string" && /^https:\/\//.test(u)) ?? null,
        unit: rm.unit_of_measure,
        per_piece: (old as any[])
          .filter((l) => l.inventory_item_id === i.id)
          .reduce<number | null>((n, l) => metresAfterTakeBack(n, { quantity: Number(l.quantity), planned_total_added: null }), perPiece.get(i.id) ?? null),
      }
    })
    .sort((a, b) => a.title.localeCompare(b.title))
}

// ─── What happened to the chosen fabric ─────────────────────────────────────

type Order = { id: string; created_at: Date; quantity: number; counted: number; weaver: { id: string; name: string | null } | null; facts: NonNullable<FabricFacts["order"]> }

/** The orders staff attached to this design for this fabric, oldest first. Another producer's own purchase never shows. */
async function readFabricOrders(container: any, designId: string, producerId: string, item: Option, readyAtWeaver: number): Promise<Order[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: designInventoryOrderLink.entryPoint,
    fields: ["inventory_orders_id"],
    filters: { design_id: designId },
  })
  const ids = ((links ?? []) as any[]).map((l) => l.inventory_orders_id).filter(Boolean)
  if (!ids.length) return []
  const { data: orders } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id", "status", "order_date", "created_at", "buyer_partner_id", "partner.id", "partner.name",
      "orderlines.quantity", "orderlines.raw_material_id", "orderlines.inventory_items.id",
      "orderlines.line_fulfillments.quantity_delta", "inventory_shipments.*",
    ],
    filters: { id: ids },
  })
  const found = ((orders ?? []) as any[])
    .filter((o) => o.status !== "Cancelled" && (!o.buyer_partner_id || o.buyer_partner_id === producerId))
    .map((o): Order | null => {
      const lines = ((o.orderlines ?? []) as any[]).filter((l) =>
        l.raw_material_id
          ? item.raw_material_ids.includes(l.raw_material_id)
          : [l.inventory_items].flat().some((i: any) => i?.id === item.inventory_item_id)
      )
      if (!lines.length) return null
      const quantity = lines.reduce((s, l) => s + Number(l.quantity ?? 0), 0)
      const counted = lines.reduce((s, l) => s + ((l.line_fulfillments ?? []) as any[]).reduce((t, f) => t + (Number(f?.quantity_delta) || 0), 0), 0)
      const box = ((o.inventory_shipments ?? []) as any[])
        .filter((s) => s && s.status !== "cancelled")
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
      const partner = Array.isArray(o.partner) ? null : o.partner
      return {
        id: o.id,
        created_at: new Date(o.created_at),
        quantity: q6(quantity),
        counted: q6(counted),
        weaver: partner?.id && o.status !== "Pending" ? { id: partner.id, name: partner.name ?? null } : null,
        facts: {
          status: o.status,
          placed_at: iso(o.order_date ?? o.created_at),
          counted_in: counted > 0,
          to_set_aside: false,
          metres: q6(counted > 0 ? counted : quantity),
          ready: readyAtWeaver >= quantity,
          parcel: box
            ? readParcel(
                { id: box.id, status: "in_transit", quantity, shipment_id: box.id, shipped_at: box.created_at },
                box,
                { to: "elsewhere", may_count_in: false, carrierName: carrierDisplayName, goods: "fabric" }
              )
            : null,
        },
      }
    })
    .filter((o): o is Order => !!o)
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())

  const counted = found.filter((o) => o.facts.counted_in)
  if (counted.length) {
    // Set aside = held for this producer since, or standing on JYT's own shelf.
    const [holds, { coreLocationIds }, places] = await Promise.all([
      (container.resolve(ORDER_INVENTORY_MODULE) as any).listMaterialEarmarks(
        { held_for_partner_id: producerId, inventory_item_id: item.inventory_item_id },
        { select: ["id", "created_at", "source_inventory_order_id"], take: null }
      ),
      resolveCoreLocationIds(container),
      Promise.all(counted.map((o) => resolveInventoryOrderDestination(container, o.id))),
    ])
    counted.forEach((o, i) => {
      const held = (holds as any[]).some((h) =>
        h.source_inventory_order_id ? h.source_inventory_order_id === o.id : new Date(h.created_at) > o.created_at
      )
      o.facts.to_set_aside = !held && !coreLocationIds.has(places[i] ?? "")
    })
  }
  return found
}

async function readUsed(container: any, runIds: string[], itemId: string, piecesOf: Map<string, number>): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!runIds.length) return out
  const logs: any[] = await (container.resolve(CONSUMPTION_LOG_MODULE) as any).listConsumptionLogs(
    { production_run_id: runIds, inventory_item_id: itemId, is_committed: true },
    { take: null }
  )
  for (const l of logs) {
    const n = Number(l.quantity) * (l.quantity_basis === "per_piece" ? piecesOf.get(l.production_run_id) ?? 1 : 1)
    out.set(l.production_run_id, q6((out.get(l.production_run_id) ?? 0) + n))
  }
  return out
}

/** Losses of the runs whose boxes were lost, and the boxes of the jobs that remake them. */
async function readLosses(container: any, requests: EstimateRequest[], producerId: string): Promise<[Losses, Map<string, Parcel[]>]> {
  const losses: Losses = new Map()
  const replaced = new Map<string, Parcel[]>()
  const runIds = requests.flatMap((r) => r.estimates).flatMap((e) =>
    e.job?.delivery?.parcels.some((p) => p.state === "lost") ? [e.job.maker_run_id] : []
  )
  if (!runIds.length) return [losses, replaced]
  const rows: any[] = await (container.resolve(FULLFILLED_ORDERS_MODULE) as any).listTransitLosses({ production_run_id: runIds }, { take: null })
  for (const l of rows) losses.set(l.production_run_id, [...(losses.get(l.production_run_id) ?? []), l])
  const jobIds = rows.map((l) => l.replacement_job_id).filter(Boolean)
  if (!jobIds.length) return [losses, replaced]
  const jobs: any[] = await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillJobs({ id: jobIds }, { take: null })
  const boxes = await readRunParcels(
    container,
    jobs.map((j) => j.production_run_id).filter(Boolean),
    await partnerOwnLocationIds(container, producerId)
  )
  for (const l of rows) {
    const runId = jobs.find((j) => j.id === l.replacement_job_id)?.production_run_id
    if (runId) replaced.set(l.production_run_id, boxes.get(runId) ?? [])
  }
  return [losses, replaced]
}

// ─── The plan ───────────────────────────────────────────────────────────────

export async function readDesignPlan(
  container: any,
  input: { design: any; producer_partner_id: string; query: DesignPlanQuery }
) {
  const { design, producer_partner_id: producerId, query: q } = input
  const now = new Date()
  const requests = await listEstimateRequests(container, design.id, producerId)
  const [[losses, replaced], options] = await Promise.all([
    readLosses(container, requests, producerId),
    readOptions(container, design.id, producerId, requests),
  ])
  const sampleChain = liveChain(requests, "sample")
  const fullChain = liveChain(requests, "production")
  const stages = (chain: EstimateRequest[]) => chain.map((r, i) => stageOf(r, i === chain.length - 1, losses, replaced))
  const sampleStages = stages(sampleChain)
  const sampleTail = sampleChain[sampleChain.length - 1] ?? null
  const fullTail = fullChain[fullChain.length - 1] ?? null
  const stopped = sampleTail?.sample?.decision?.decision === "stop"
  const showSample = !!sampleTail || !fullTail
  const showFull = !!fullTail || !stopped
  const fullStages = fullTail ? stages(fullChain) : expectedFull(sampleChain)

  const askedFor = (r: EstimateRequest | null): number | null => Number((r?.facets as any)?.quantity) || null
  const samplePieces = showSample ? askedFor(sampleTail) ?? 1 : null
  const agreed = fullTail && acceptedOf(fullTail) ? askedFor(fullTail) : null
  const quantity = agreed ?? q.quantity ?? askedFor(fullTail) ?? sampleTail?.full_quantity ?? null

  // ── which fabric
  const lines: any[] = options.length
    ? await (container.resolve(ORDER_INVENTORY_MODULE) as any).listPurchaseBillMaterials(
        {
          design_id: design.id,
          producer_partner_id: producerId,
          inventory_item_id: options.map((o) => o.inventory_item_id),
          status: ["awaiting_payment", "active", "closed"],
        },
        { order: { created_at: "DESC" }, take: null }
      )
    : []
  // A sample in each of several fabrics: none is "the" fabric until one is chosen for the full order.
  const several = showSample && sampleChain[0]?.fabric_mode === "each"
  const samplePiecesIn = (itemId: string) =>
    several ? Number((((sampleChain[0].facets as any)?.materials ?? []) as any[]).find((m) => m.inventory_item_id === itemId)?.pieces ?? 0) : samplePieces
  const sampleInTheirs = inMakersFabric(sampleChain)
  const fullInTheirs = fullTail ? inMakersFabric(fullChain) : sampleInTheirs
  const named = [...fullChain, ...sampleChain].flatMap((r) => ((r.facets as any)?.materials ?? []) as any[]).filter((m) => m.source === "jyt")
  const has = (id: string | null | undefined) => options.find((o) => o.inventory_item_id === id) ?? null
  let chosen = q.material_id
    ? has(q.material_id)
    : several
    ? has(sampleTail?.sample?.full_order_fabric_id)
    : has(lines.find((l) => l.status !== "closed")?.inventory_item_id) ??
      has(named.length === 1 ? named[0].inventory_item_id : null) ??
      (options.length === 1 ? options[0] : null)
  if (chosen && q.per_piece) {
    chosen = { ...chosen, per_piece: q.per_piece }
    options.splice(options.findIndex((o) => o.inventory_item_id === chosen!.inventory_item_id), 1, chosen)
  }

  // ── whose warehouse counts as "at the maker"
  const mayAsk = q.maker_id
    ? await assertMakerForDesignFabric(container, design.id, q.maker_id).then(() => q.maker_id!, () => null)
    : null
  const sampleDone = sampleStages[0]?.run?.status === "completed"
  const makerOf = (s: StageFacts[]) => (s[0]?.run || s[0]?.request === "paid" ? s[0].maker?.id : q.maker_id ? mayAsk : s[0]?.maker?.id) ?? null
  const sampleMaker = makerOf(sampleStages.length ? sampleStages : fullStages)
  const fullMaker = makerOf(fullStages)
  const read = (maker: string | null) =>
    readFabricStock(container, { producer_partner_id: producerId, design_id: design.id, items: options, maker_partner_id: maker })
  const sampleStock = await read(showSample && !sampleDone ? sampleMaker : fullMaker)
  const fullStock = showSample && !sampleDone && sampleMaker !== fullMaker ? await read(fullMaker) : sampleStock

  const poolsFor = (o: Option): { sample: FabricPlaces; full: FabricPlaces } => {
    const s = sampleStock.get(o.inventory_item_id)!
    const f = fullStock.get(o.inventory_item_id)!
    const need = showSample && !sampleDone && !stopped ? metresNeeded(samplePiecesIn(o.inventory_item_id), o.per_piece) ?? 0 : null
    return { sample: allMetres(s), full: need === null ? allMetres(f) : poolAfterSample(f.free, s.taken, need) }
  }
  const enough = (pool: FabricPlaces, pieces: number | null, per: number | null) => {
    const n = piecesFrom(pool.at_maker, per)
    return n === null || !pieces ? null : n >= pieces
  }
  const fabric_options = options.map((o) => {
    const pools = poolsFor(o)
    const pool = showSample && !sampleDone ? pools.sample : pools.full
    return {
      material_id: o.inventory_item_id,
      title: o.title,
      photo: o.photo,
      unit: o.unit,
      per_piece: o.per_piece,
      held_at_maker: pool.at_maker,
      at_jyt: pool.at_jyt,
      pieces_now: piecesFrom(pool.at_maker, o.per_piece),
      enough_for_sample: showSample ? sampleDone || enough(pools.sample, samplePiecesIn(o.inventory_item_id), o.per_piece) : null,
      enough_for_full: enough(pools.full, quantity, o.per_piece),
      chosen: o.inventory_item_id === chosen?.inventory_item_id,
    }
  })

  // ── what happened to it
  const fabricFor: { sample: FabricFacts | null; full: FabricFacts | null } = { sample: null, full: null }
  let weaver: { id: string; name: string | null } | null = null
  let weaveDays: Days = null
  if (chosen) {
    const item = chosen
    const id = item.inventory_item_id
    const stock: FabricStock = fullStock.get(id)!
    const pools = poolsFor(item)
    const mine = lines.filter((l) => l.inventory_item_id === id)
    const runOf = (s: StageFacts[]) => s[0]?.run?.id ?? null
    const piecesOf = new Map<string, number>()
    if (runOf(sampleStages) && samplePiecesIn(id)) piecesOf.set(runOf(sampleStages)!, samplePiecesIn(id)!)
    if (runOf(fullStages) && quantity) piecesOf.set(runOf(fullStages)!, quantity)
    const [orders, used, boxes] = await Promise.all([
      readFabricOrders(container, design.id, producerId, item, allMetres(stock).at_weaver),
      readUsed(container, [...piecesOf.keys()], id, piecesOf),
      readTransferParcels(container, mine.map((l) => l.transfer_id).filter(Boolean)),
    ])
    weaver = stock.fabric_maker ?? [...orders].reverse().find((o) => o.weaver)?.weaver ?? null
    weaveDays = stock.weave_days

    const sampleRun = sampleStages[0]?.run ?? null
    const during = (at: Date) => showSample && (!sampleRun?.done_at || at.getTime() < new Date(sampleRun.done_at).getTime())
    const lineIn = (sample: boolean) => mine.find((l) => during(new Date(l.created_at)) === sample) ?? null
    // An order is the sample's only when the sample would lack its metres without it.
    const forSample = (o: Order) =>
      showSample &&
      !(sampleRun?.started_at && new Date(sampleRun.started_at) <= o.created_at) &&
      !(fullTail && new Date(fullTail.created_at) <= o.created_at) &&
      (!sampleRun?.started_at || !!o.facts.counted_in) &&
      q6(pools.sample.at_maker - o.counted) < (metresNeeded(samplePiecesIn(id), item.per_piece) ?? 0)
    const facts = (sample: boolean): FabricFacts => {
      const phase = sample ? sampleStages : fullStages
      const maker = sample ? sampleMaker : fullMaker
      const line = lineIn(sample)
      const order = [...orders].reverse().find((o) => forSample(o) === sample) ?? null
      const there = !!line && (!!line.received_at || (line.source === "earmark" && !line.transfer_id))
      return {
        material_id: id,
        unit: item.unit,
        per_piece: item.per_piece,
        pool: sample ? pools.sample : pools.full,
        used: runOf(phase) ? used.get(runOf(phase)!) ?? null : null,
        weave_days: weaveDays,
        weaver: order?.weaver ?? weaver,
        line: line && {
          unpaid: line.status === "awaiting_payment",
          at_maker: there && (!maker || line.maker_partner_id === maker),
          parcel: boxes.get(line.transfer_id) ?? null,
          taken_at: iso(line.created_at),
          received_at: iso(line.received_at),
        },
        order: order?.facts ?? null,
      }
    }
    fabricFor.sample = facts(true)
    fabricFor.full = facts(false)
  }

  const choose = options.length > 0 && !chosen
  const phases: PlanPhase[] = [designPhase(iso(design.created_at), mediaIds(design))]
  const decision = sampleTail?.sample
  if (showSample) {
    phases.push(
      planPhase(
        {
          key: "sample",
          pieces: samplePieces,
          fabric: several || sampleInTheirs ? null : fabricFor.sample,
          choose_fabric: choose && !several && !sampleInTheirs,
          several_fabrics: several,
          show_choose: true,
          stages: sampleStages.length ? sampleStages : [emptyStage()],
          decide: decision?.decision ? (stopped ? "stopped" : "done") : decision?.can_decide ? "now" : "no",
        },
        now
      )
    )
  }
  if (showFull) {
    phases.push(
      planPhase(
        { key: "full", pieces: quantity, fabric: fullInTheirs ? null : fabricFor.full, choose_fabric: choose && !fullInTheirs, show_choose: !showSample, stages: fullStages, decide: "no" },
        now,
        { blocked: showSample }
      )
    )
  }

  // ── who is on it
  const partners: PlanPartner[] = []
  if (chosen && weaver?.name && !(sampleInTheirs && fullInTheirs)) {
    partners.push({ id: weaver.id, name: weaver.name, role: "fabric", state: fabricPartnerState(phases), days: weaveDays })
  }
  const working = fullTail ? fullChain : sampleChain
  const workStages = fullTail ? fullStages : sampleStages
  working.forEach((r, i) => {
    const took = acceptedOf(r)
    const technique = String((r.facets as any)?.technique ?? "")
    for (const e of took ? [took] : r.estimates.filter((x) => x.state === "firm")) {
      if (!e.maker.name) continue
      partners.push({
        id: e.maker.id,
        name: e.maker.name,
        role: /stitch|tailor|sew/i.test(technique) ? "stitching" : "other",
        state: took ? makerPartnerState(workStages[i], i === working.length - 1) : "price_in",
        days: daysOf([e.lead_time_days]),
      })
    }
  })

  return { quantity, needs: choose && !several && !(sampleInTheirs && fullInTheirs) ? ["choose_fabric"] : [], phases, partners, fabric_options }
}

const mediaIds = (design: any): string[] =>
  (Array.isArray(design.media_files) ? design.media_files : []).map((m: any) => m?.id).filter((id: unknown): id is string => typeof id === "string")
