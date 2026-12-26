import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { readIncomingDeliveries } from "../api/partners/lib/incoming-deliveries"
import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import { resolveDesignThumbnail } from "./design-thumbnail"
import { loadSupplierShipments } from "./dropship-supplier"
import { loadLinkMakerShipments } from "./jyt-link-maker-shipments"

/**
 * #2948 — one Orders list for partners (founder, 2026-12-20).
 *
 * The partner Orders list (`kind=all`) holds sales and work orders. Three more
 * things a partner acts on are orders too, but live elsewhere:
 *
 *  - `dropship`     orders the partner ships for another seller (Ship for sellers)
 *  - `incoming`     goods admin sends to the partner's warehouse for production
 *  - `design_draft` designs the partner made that are not ordered yet
 *
 * Each is turned into an order-shaped row here, with `order_kind` saying what it
 * is and `link` saying where it opens, so one table can list them all. These
 * sources are small and unpaged (≤200 shipments, a partner's own deliveries and
 * drafts), so they are read whole and merged into the paged list by date.
 */
export type ExtraOrderKind = "dropship" | "incoming" | "design_draft"

export type ExtraOrderRow = {
  id: string
  display_id: number | null
  created_at: string | null
  order_kind: ExtraOrderKind
  link: string
  title: string
  unified_order_status: { partner_status: string }
  total: null
  currency_code: null
  designs?: { id: string; name: string | null; thumbnail: string | null }[]
}

const DROPSHIP_STATUS: Record<string, string> = {
  new: "new",
  accepted: "accepted",
  label_booked: "label_booked",
  shipped: "shipped",
  delivered: "delivered",
}

/** PURE: a Ship-for-sellers shipment as an order row. */
export function dropshipRow(s: any): ExtraOrderRow {
  const items = (s?.items ?? []) as any[]
  const pieces = items.reduce((n, i) => n + (Number(i?.quantity) || 0), 0)
  const seller = s?.seller_name ? `For ${s.seller_name}` : "For a seller"
  // An order from a seller's own server has no JYT order number: show the seller's.
  const ref = !s?.display_id && s?.display_ref ? ` · order ${s.display_ref}` : ""
  return {
    id: String(s.order_id),
    display_id: s?.display_id ?? null,
    created_at: s?.created_at ?? null,
    order_kind: "dropship",
    link: `/orders/ship-for-sellers/${s.order_id}`,
    title: `${seller}${ref} · ${pieces} ${pieces === 1 ? "piece" : "pieces"}`,
    unified_order_status: { partner_status: DROPSHIP_STATUS[s?.status] ?? "new" },
    total: null,
    currency_code: null,
  }
}

/** PURE: an incoming delivery (goods sent to the partner's warehouse) as an order row. */
export function incomingRow(d: any): ExtraOrderRow {
  const received = (d?.lines ?? []).some((l: any) => Number(l?.received) > 0)
  const status = d?.fully_received ? "received" : received ? "partial" : "on_the_way"
  const from = d?.from ? `From ${d.from}` : "Incoming delivery"
  return {
    id: String(d.id),
    display_id: null,
    created_at: d?.created_at ?? d?.order_date ?? null,
    order_kind: "incoming",
    link: `/orders/incoming/${d.id}/receive`,
    title: `${from} · ${(d?.lines ?? []).length} ${(d?.lines ?? []).length === 1 ? "item" : "items"}`,
    unified_order_status: { partner_status: status },
    total: null,
    currency_code: null,
  }
}

/** PURE: a design the partner made that has not become an order yet. */
export function designDraftRow(d: any): ExtraOrderRow {
  return {
    id: String(d.id),
    display_id: null,
    created_at: d?.created_at ?? null,
    order_kind: "design_draft",
    link: `/designs/${d.id}`,
    title: d?.name || "Untitled design",
    unified_order_status: { partner_status: "not_ordered" },
    total: null,
    currency_code: null,
    designs: [{ id: String(d.id), name: d?.name ?? null, thumbnail: resolveDesignThumbnail(d) }],
  }
}

/** Design statuses that are finished with, not waiting to be ordered. */
const CLOSED_DESIGN_STATUS = new Set(["Rejected", "Superseded"])

/**
 * PURE: which owned designs are "not ordered yet": no production run, not on
 * any of the partner's design work orders, and not closed.
 */
export function unorderedDesigns(
  owned: any[],
  designIdsWithRun: Set<string>,
  designIdsOnOrders: Set<string>
): any[] {
  return (owned ?? []).filter(
    (d) =>
      d?.id &&
      !CLOSED_DESIGN_STATUS.has(d?.status) &&
      !designIdsWithRun.has(String(d.id)) &&
      !designIdsOnOrders.has(String(d.id))
  )
}

/** PURE: the search box (`q`) for extra rows: a plain match on title, number or id. */
export function matchesQ(row: ExtraOrderRow, q: unknown): boolean {
  const needle = String(q ?? "").trim().toLowerCase()
  if (!needle) return true
  return [row.title, row.id, row.display_id == null ? "" : String(row.display_id)]
    .join(" ")
    .toLowerCase()
    .includes(needle)
}

/**
 * PURE: extra rows only answer a search. A status or date filter speaks the
 * order vocabulary these rows do not have, so with one of those set they are
 * left out rather than shown under a filter they do not match.
 */
export function extrasApply(baseFilters: Record<string, any> | undefined): boolean {
  return !Object.entries(baseFilters ?? {}).some(
    ([k, v]) => k !== "q" && !(k === "status" && isHideCancelledDefault(v))
  )
}

/**
 * The design/inventory lists hide cancelled work by default with
 * `status: { $ne: "canceled" }` (lib/partner-cancelled-visibility.ts). That is
 * not a filter the partner chose, so it does not hide the extra rows.
 */
const isHideCancelledDefault = (v: unknown): boolean =>
  !!v &&
  typeof v === "object" &&
  Object.keys(v as object).length === 1 &&
  (v as any).$ne === "canceled"

const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await fn()
  } catch {
    return fallback
  }
}

/**
 * Read the extra rows of the given kinds for one partner. Each source fails on
 * its own: a broken source drops its rows, never the whole Orders list.
 *
 * `inventoryWorkOrderIds` are the partner's inventory work orders, so an
 * incoming delivery the list already shows (admin sent it to this same
 * partner) is not listed twice.
 */
export async function loadExtraOrderRows(
  container: any,
  input: {
    partnerId: string
    kinds: ExtraOrderKind[]
    inventoryWorkOrderIds?: string[]
    designWorkOrderIds?: string[]
  }
): Promise<ExtraOrderRow[]> {
  const { partnerId, kinds } = input
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const rows: ExtraOrderRow[] = []

  if (kinds.includes("dropship")) {
    // #3062: orders from sellers on a dedicated server are shipped the same way
    // and sit in the same list. Read apart, so one failing does not hide the other.
    const [shipments, fromInstances] = await Promise.all([
      safe(() => loadSupplierShipments(container, partnerId), [] as any[]),
      safe(() => loadLinkMakerShipments(container, partnerId), [] as any[]),
    ])
    rows.push(...shipments.map(dropshipRow), ...fromInstances.map(dropshipRow))
  }

  if (kinds.includes("incoming")) {
    const deliveries = await safe(async () => {
      const { location_id } = await resolvePartnerHomeLocationById(container, partnerId)
      if (!location_id) return [] as any[]
      return (await readIncomingDeliveries(container, location_id, true)) as any[]
    }, [] as any[])
    const alreadyListed = await safe(async () => {
      const ids = input.inventoryWorkOrderIds ?? []
      if (!ids.length) return new Set<string>()
      const { data } = await query.graph({
        entity: "work_order",
        fields: ["id", "inventory_order_id"],
        filters: { id: ids },
      })
      return new Set<string>(
        (data ?? []).map((w: any) => w?.inventory_order_id).filter(Boolean)
      )
    }, new Set<string>())
    rows.push(...deliveries.filter((d) => !alreadyListed.has(String(d?.id))).map(incomingRow))
  }

  if (kinds.includes("design_draft")) {
    const drafts = await safe(async () => {
      const { data: owned } = await query.graph({
        entity: "design",
        fields: ["id", "name", "status", "created_at", "media_files", "moodboard", "metadata"],
        filters: { owner_partner_id: partnerId } as any,
        pagination: { skip: 0, take: 200, order: { created_at: "DESC" } },
      })
      const ids = (owned ?? []).map((d: any) => String(d.id))
      if (!ids.length) return [] as any[]
      const { data: runs } = await query.graph({
        entity: "production_runs",
        fields: ["id", "design_id"],
        filters: { design_id: ids },
      })
      const withRun = new Set<string>(
        (runs ?? []).map((r: any) => r?.design_id).filter(Boolean)
      )
      const onOrders = new Set<string>()
      const workIds = input.designWorkOrderIds ?? []
      if (workIds.length) {
        const { data: work } = await query.graph({
          entity: "work_order",
          fields: ["id", "items.design_id"],
          filters: { id: workIds },
        })
        for (const w of work ?? []) {
          for (const i of w?.items ?? []) if (i?.design_id) onOrders.add(String(i.design_id))
        }
      }
      return unorderedDesigns(owned ?? [], withRun, onOrders)
    }, [] as any[])
    rows.push(...drafts.map(designDraftRow))
  }

  return rows
}
