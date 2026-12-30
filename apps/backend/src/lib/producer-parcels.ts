/**
 * Where a maker's pieces are, as their PRODUCER may know it: which courier,
 * its number and how far it is. One reader for the design's requests, the run
 * page and the sample rules; the words come from `parcel.ts`.
 *
 * Nothing about the maker leaves here: no address, no label, no pickup name.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import {
  type Parcel,
  type ParcelState,
  type ParcelTo,
  type SampleReceipt,
  overallState,
  readParcel,
  receiptOf,
  sampleReceipt,
} from "../modules/fullfilled_orders/lib/parcel"
import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { HANDOVER_TO_RUN_KEY } from "../workflows/production-runs/lib/estimate-stage"
import { runSendToTarget } from "../workflows/production-runs/lib/run-send-to"
import { isEstimateSampleRun } from "../workflows/production-runs/lib/sample-run"
import { partnerOwnLocationIds } from "./producer-run-access"
import { carrierDisplayName } from "./public-tracking"

/** PURE: who a hop goes to. No place and no order = counted in from the maker's own hand. */
export function parcelTo(
  t: { to_location_id?: string | null; to_order_id?: string | null; metadata?: Record<string, any> | null },
  producerLocationIds: string[]
): ParcelTo {
  if (t.metadata?.[HANDOVER_TO_RUN_KEY]) return "next_stage"
  if (t.to_location_id ? producerLocationIds.includes(t.to_location_id) : !t.to_order_id) return "you"
  return "elsewhere"
}

/** Every live or finished box of these runs, by run id. Two reads, however many runs. */
export async function readRunParcels(
  container: any,
  runIds: string[],
  producerLocationIds: string[]
): Promise<Map<string, Parcel[]>> {
  const out = new Map<string, Parcel[]>()
  if (!runIds.length) return out
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const transfers: any[] = await goods.listGoodsTransfers(
    { production_run_id: runIds, status: ["draft", "in_transit", "delivered"] },
    { order: { created_at: "ASC" }, take: null }
  )
  const shipmentIds = Array.from(new Set(transfers.map((t) => t.shipment_id).filter(Boolean)))
  const shipments: any[] = shipmentIds.length ? await goods.listInventoryShipments({ id: shipmentIds }, { take: null }) : []
  const byId = new Map(shipments.map((s) => [s.id, s]))
  for (const t of transfers) {
    const to = parcelTo(t, producerLocationIds)
    const parcel = readParcel(t, byId.get(t.shipment_id), { to, may_count_in: to === "you", carrierName: carrierDisplayName })
    out.set(t.production_run_id, [...(out.get(t.production_run_id) ?? []), parcel])
  }
  return out
}

/** Fabric JYT sends to a maker, by transfer id, as that maker may see it. */
export async function readTransferParcels(container: any, transferIds: string[]): Promise<Map<string, Parcel>> {
  if (!transferIds.length) return new Map()
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const transfers: any[] = await goods.listGoodsTransfers({ id: transferIds }, { take: null })
  const shipmentIds = transfers.map((t) => t.shipment_id).filter(Boolean)
  const shipments: any[] = shipmentIds.length ? await goods.listInventoryShipments({ id: shipmentIds }, { take: null }) : []
  const byId = new Map(shipments.map((s) => [s.id, s]))
  return new Map(
    transfers.map((t) => [
      t.id,
      readParcel(t, byId.get(t.shipment_id), { to: "you", may_count_in: true, carrierName: carrierDisplayName, goods: "fabric" }),
    ])
  )
}

export type DeliveryPlaceReason = "goes_to_next_stage" | "no_warehouse" | "several_warehouses" | "not_set" | null

/** PURE: why nobody has said where the pieces go, for the screens. Null = it is set. */
export function placeReason(
  run: { send_to_kind?: any; send_to_location_id?: string | null; send_to_order_id?: string | null },
  hasNextStage: boolean,
  producerLocationIds: string[]
): DeliveryPlaceReason {
  if (hasNextStage) return "goes_to_next_stage"
  if (runSendToTarget(run)) return null
  if (!producerLocationIds.length) return "no_warehouse"
  return producerLocationIds.length > 1 ? "several_warehouses" : "not_set"
}

/** The producer's own warehouse, only when there is exactly one to choose. */
export const onlyWarehouse = (producerLocationIds: string[]): string | null =>
  producerLocationIds.length === 1 ? producerLocationIds[0] : null

/** Does a live request come after this one? Then its pieces go to the next maker. */
export async function requestsWithLaterStage(container: any, inquiryIds: string[]): Promise<Set<string>> {
  if (!inquiryIds.length) return new Set()
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const { rows } = await pg.raw(
    `select distinct after_inquiry_id as id from design_inquiry
      where after_inquiry_id = any(?) and cancelled_at is null and deleted_at is null`,
    [inquiryIds]
  )
  return new Set(rows.map((r: any) => r.id))
}

export type RunDelivery = {
  production_run_id: string
  state: ParcelState
  parcels: Parcel[]
  can_count_in: boolean
  /** A finished sample handed over in person, with no parcel to count: count it in directly. */
  can_count_in_by_hand: boolean
  delivery_place: { set: boolean; by_default: boolean; reason: DeliveryPlaceReason }
}

type RunRow = {
  id: string
  status?: string | null
  run_type?: string | null
  metadata?: any
  send_to_kind?: any
  send_to_location_id?: string | null
  send_to_order_id?: string | null
  send_to_set_by?: string | null
}

/** PURE */
export function runDelivery(run: RunRow, parcels: Parcel[], hasNextStage: boolean, producerLocationIds: string[]): RunDelivery {
  const reason = placeReason(run, hasNextStage, producerLocationIds)
  return {
    production_run_id: run.id,
    state: overallState(parcels),
    parcels,
    can_count_in: parcels.some((p) => p.can_count_in),
    can_count_in_by_hand: isEstimateSampleRun(run) && !hasNextStage && run.status === "completed" && !parcels.some((p) => p.to === "you") && !sentElsewhere(run, producerLocationIds),
    delivery_place: { set: reason === null, by_default: reason === null && run.send_to_set_by === "default", reason },
  }
}

const sentElsewhere = (run: RunRow, producerLocationIds: string[]): boolean => {
  const to = runSendToTarget(run)
  return !!to && !(to.kind === "location" && producerLocationIds.includes(to.locationId))
}

/** The same for many runs at once: four reads, however many. */
export async function readRunDeliveries(container: any, runs: RunRow[], producerId: string): Promise<Map<string, RunDelivery>> {
  if (!runs.length) return new Map()
  const mine = await partnerOwnLocationIds(container, producerId)
  const inquiryOf = (r: RunRow): string | undefined => r.metadata?.design_inquiry_id
  const [parcels, staged] = await Promise.all([
    readRunParcels(container, runs.map((r) => r.id), mine),
    requestsWithLaterStage(container, runs.map(inquiryOf).filter((id): id is string => !!id)),
  ])
  return new Map(runs.map((r) => [r.id, runDelivery(r, parcels.get(r.id) ?? [], staged.has(inquiryOf(r) ?? ""), mine)]))
}

// ─── The sample rule ────────────────────────────────────────────────────────

const MAX_REPLACEMENTS = 5

/**
 * Has the producer got this sample? Only a SAMPLE's last stage is asked for.
 * A box lost on the way is settled by the producer's own choice; when they
 * took a replacement, that job's pieces count for this one.
 */
export async function readSampleReceipt(container: any, runId: string | null | undefined, producerId: string): Promise<SampleReceipt> {
  if (!runId) return receiptOf("not_needed")
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const first: any = await runs.retrieveProductionRun(runId)
  if (!isEstimateSampleRun(first)) return receiptOf("not_needed")
  const inquiryId = first.metadata.design_inquiry_id as string
  if ((await requestsWithLaterStage(container, [inquiryId])).size) return receiptOf("not_needed")

  const mine = await partnerOwnLocationIds(container, producerId)
  const goods: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  let current = runId
  let receipt = receiptOf("not_received")
  for (let i = 0; i < MAX_REPLACEMENTS; i++) {
    const [parcels, lost] = await Promise.all([
      readRunParcels(container, [current], mine),
      goods.listTransitLosses({ production_run_id: current }, { take: null }),
    ])
    receipt = sampleReceipt({ parcels: parcels.get(current) ?? [], lost })
    if (receipt.code !== "replacement_coming") return receipt
    const jobId = lost.find((l: any) => l.producer_choice === "replacement")?.replacement_job_id
    const [job] = jobId ? await bills.listPurchaseBillJobs({ id: jobId }, { take: 1 }) : []
    if (!job?.production_run_id) return receipt
    current = job.production_run_id
  }
  return receipt
}
