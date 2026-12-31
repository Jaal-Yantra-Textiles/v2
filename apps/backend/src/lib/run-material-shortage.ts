import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { listOrdersAwaitingCount } from "../workflows/inventory_orders/lib/awaiting-count"
import { listDeliveredUncounted } from "../workflows/inventory_orders/lib/delivered-uncounted"
import {
  HOLDING_STATUSES,
  RUN_MATERIAL_SOURCE,
  materialKey,
  runMaterialExternalId,
} from "../workflows/production-runs/lib/run-material-reservations"
import { readRunAppliedUse } from "./material-loans"
import { readRunAllocation } from "./production-run-allocation"

/**
 * Is the cloth issued to a run actually on the shelf it is issued from?
 *
 * Read-only: it reports, it never holds or releases stock (the reservation
 * reconciler does that). It exists because a run can be sent to a maker while
 * the books show none of its cloth there — the parcel arrived, nobody counted
 * it in — and the only trace was one line in an API reply (2026-12-22, Meridian
 * Tailors, 4.3 m of Suryaloom denim issued against 0 m counted).
 */

export type MaterialShortageRow = {
  inventory_item_id: string
  title: string | null
  location_id: string
  location_name: string | null
  /** Issued to this run. */
  wanted: number
  /** Free at that location, counting this run's own hold as free to it. */
  available: number
  short: number
}

export type UncountedParcel = {
  id: string
  from: string | null
  awaiting_quantity: number
  /** Days since the courier delivered or the supplier dispatched; null if unknown. */
  days: number | null
  delivered_by_courier: boolean
}

export type RunMaterialShortage = {
  rows: MaterialShortageRow[]
  /** Uncounted parcels at the locations that are short: the likely reason. */
  uncounted_parcels: UncountedParcel[]
  /** One plain sentence for a banner or a tool reply; null when nothing is short. */
  message: string | null
}

const TOLERANCE = 0.01
const round = (n: number) => Math.round(n * 1000) / 1000

/**
 * PURE — the short rows. A line with no location or no positive quantity is
 * not an issue of stock from a shelf, so it cannot be short. A line whose use
 * has already come off stock is done, not short.
 */
export function shortageRows(input: {
  status: string | null | undefined
  allocation: Array<{ inventory_item_id: string; location_id: string | null; planned_quantity: number | null; title?: string | null }>
  availableByKey: Record<string, number>
  appliedKeys?: Set<string> | string[]
  locationNames?: Record<string, string>
}): MaterialShortageRow[] {
  if (!HOLDING_STATUSES.has(String(input.status))) return []
  const applied = new Set(input.appliedKeys ?? [])
  const out: MaterialShortageRow[] = []
  for (const a of input.allocation) {
    const wanted = Number(a.planned_quantity)
    if (!a.inventory_item_id || !a.location_id || !Number.isFinite(wanted) || wanted <= 0) continue
    const key = materialKey(a.inventory_item_id, a.location_id)
    if (applied.has(key)) continue
    // No level row at all means nothing was ever counted in there: 0, not unknown.
    const available = Math.max(0, Number(input.availableByKey[key] ?? 0) || 0)
    const short = wanted - available
    if (short <= TOLERANCE) continue
    out.push({
      inventory_item_id: a.inventory_item_id,
      title: a.title ?? null,
      location_id: a.location_id,
      location_name: input.locationNames?.[a.location_id] ?? null,
      wanted: round(wanted),
      available: round(available),
      short: round(short),
    })
  }
  return out
}

/** PURE — the sentence shown to a person. */
export function shortageMessage(rows: MaterialShortageRow[], parcels: UncountedParcel[]): string | null {
  if (!rows.length) return null
  const first = rows[0]
  const where = first.location_name || "its location"
  const what = `${first.wanted} of ${first.title || "a material"} issued, ${first.available} counted in at ${where}`
  const more = rows.length > 1 ? ` (and ${rows.length - 1} more)` : ""
  const why = parcels.length
    ? ` ${parcels.length === 1 ? "A parcel" : `${parcels.length} parcels`} for that location ${parcels.length === 1 ? "has" : "have"} arrived or been sent and not been counted in: count ${parcels.length === 1 ? "it" : "them"} in so the stock is right.`
    : " Nothing is on its way there in our books."
  return `Stock is short for this run: ${what}${more}.${why}`
}

export async function readRunMaterialShortage(
  container: MedusaContainer,
  run: { id: string; status?: string | null }
): Promise<RunMaterialShortage> {
  const empty: RunMaterialShortage = { rows: [], uncounted_parcels: [], message: null }
  if (!HOLDING_STATUSES.has(String(run?.status))) return empty

  const allocation = await readRunAllocation(container, run.id)
  const issued = allocation.filter((a) => a.location_id && Number(a.planned_quantity) > 0)
  if (!issued.length) return empty

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const inventoryService: any = container.resolve(Modules.INVENTORY)

  const { data: levels } = await query.graph({
    entity: "inventory_level",
    fields: ["inventory_item_id", "location_id", "stocked_quantity", "reserved_quantity"],
    filters: { inventory_item_id: [...new Set(issued.map((a) => a.inventory_item_id))] },
  })
  const availableByKey: Record<string, number> = {}
  for (const lv of (levels || []) as any[]) {
    availableByKey[materialKey(lv.inventory_item_id, lv.location_id)] =
      Number(lv.stocked_quantity ?? 0) - Number(lv.reserved_quantity ?? 0)
  }
  // This run's own hold is stock it may use: add it back.
  const externalId = runMaterialExternalId(run.id)
  const holds = (await inventoryService.listReservationItems({ external_id: externalId } as any, { take: null })) || []
  for (const r of holds as any[]) {
    if (r?.external_id !== externalId || r?.metadata?.source !== RUN_MATERIAL_SOURCE) continue
    const key = materialKey(r.inventory_item_id, r.location_id)
    if (key in availableByKey) availableByKey[key] += Number(r.quantity ?? 0)
  }

  const { appliedKeys } = await readRunAppliedUse(container, run.id)
  const locationIds = [...new Set(issued.map((a) => a.location_id as string))]
  const { data: locations } = await query.graph({ entity: "stock_location", fields: ["id", "name"], filters: { id: locationIds } })
  const locationNames = Object.fromEntries(((locations || []) as any[]).map((l) => [l.id, l.name]))

  const rows = shortageRows({
    status: run.status,
    allocation: issued.map((a) => ({
      inventory_item_id: a.inventory_item_id,
      location_id: a.location_id,
      planned_quantity: a.planned_quantity,
      title: a.inventory_item?.title ?? a.inventory_item?.sku ?? null,
    })),
    availableByKey,
    appliedKeys: appliedKeys as any,
    locationNames,
  })
  if (!rows.length) return empty

  // Why it might be short: parcels for those locations nobody has counted in.
  const shortLocations = new Set(rows.map((r) => r.location_id))
  let parcels: UncountedParcel[] = []
  try {
    const dispatched = await listOrdersAwaitingCount(container)
    const delivered = await listDeliveredUncounted(container, { excludeOrderIds: dispatched.map((o) => o.id) })
    parcels = [
      ...delivered
        .filter((o) => o.destination_location_id && shortLocations.has(o.destination_location_id))
        .map((o) => ({ id: o.id, from: o.partner_name, awaiting_quantity: o.awaiting_quantity, days: o.days_since_delivered, delivered_by_courier: true })),
      ...dispatched
        .filter((o) => o.destination_location_id && shortLocations.has(o.destination_location_id))
        .map((o) => ({ id: o.id, from: o.partner_name, awaiting_quantity: o.awaiting_quantity, days: o.days_since_dispatch, delivered_by_courier: Boolean(o.carrier_delivered) })),
    ]
  } catch {
    // The shortage itself is the fact; the reason is a hint and may be left off.
    parcels = []
  }

  return { rows, uncounted_parcels: parcels, message: shortageMessage(rows, parcels) }
}
