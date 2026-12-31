import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { resolveDesignThumbnail } from "../../lib/design-thumbnail"
import {
  extrasApply,
  loadExtraOrderRows,
  matchesQ,
  type ExtraOrderKind,
} from "../../lib/partner-order-extras"
import { withOrderPay } from "../../lib/work-orders/expected-pay"
import { withOwnCurrency } from "../../lib/work-orders/own-currency"
import {
  listPartnerWorkOrderIds,
  listWorkOrdersPage,
  workOrderReadsEnabled,
} from "../../lib/work-orders/read-work-orders"
import {
  listPartnerOrdersWorkflow,
  type ListPartnerOrdersWorkflowInput,
} from "./list-partner-orders"

type Page = { orders: any[]; count: number; offset: number; limit: number }

/**
 * #2264 S2 — the partner orders list, reading work orders from `work_order`
 * when `WORK_ORDER_READS=true`.
 *
 * The single door for `GET /partners/orders` and its admin inspection mirror
 * `GET /admin/partners/:id/orders`, so the two cannot disagree about a list.
 *
 * - flag off, or `kind=retail`: the existing workflow, untouched.
 * - `kind=design|inventory`: this partner's work orders, superseded artifacts
 *   removed, filtered/sorted/paged in SQL on `work_order`.
 * - `kind=all`: retail from core ∪ work orders from `work_order`, merged in the
 *   requested order. Each source is read to `skip + take` so the merged page is
 *   exact; `count` is the sum.
 */
export async function listPartnerOrders(
  container: any,
  input: PartnerOrdersListInput
): Promise<Page> {
  // #2948 — `all` and `design` carry the extra rows only for a client that
  // asks (`extras=true`). Apps already on partners' phones decode every row as
  // a numbered, priced order; a design with no number or total would fail the
  // whole page there. `ship_for_sellers` / `incoming` are new kinds that only
  // a new client sends, so they always hold theirs.
  const wantsExtras =
    input.kind === "ship_for_sellers" || input.kind === "incoming" || input.extras === true
  const extraKinds =
    input.partnerId && wantsExtras && extrasApply(input.baseFilters)
      ? EXTRAS_FOR[input.kind] ?? []
      : []

  // #2948 — Ship for sellers / Incoming: only the extra rows of that kind.
  if (input.kind === "ship_for_sellers" || input.kind === "incoming") {
    const extras = extraKinds.length
      ? await loadExtras(container, input, extraKinds)
      : []
    return {
      orders: mergeByOrder(extras, input.order).slice(input.skip, input.skip + input.take),
      count: extras.length,
      offset: input.skip,
      limit: input.take,
    }
  }

  const baseInput = input as ListPartnerOrdersWorkflowInput
  if (!extraKinds.length) return listTagged(container, baseInput)

  // #2948 — `all` and `design` also hold the extra rows: read the base list to
  // `skip + take` (as `all` already does for its two sources), merge by the
  // requested order, then cut the page.
  const window = input.skip + input.take
  const base = await listTagged(container, { ...baseInput, skip: 0, take: window })
  const extras = await loadExtras(container, input, extraKinds)
  return {
    orders: mergeByOrder([...base.orders, ...extras], input.order).slice(
      input.skip,
      input.skip + input.take
    ),
    count: base.count + extras.length,
    offset: input.skip,
    limit: input.take,
  }
}

export type PartnerOrdersListKind =
  | ListPartnerOrdersWorkflowInput["kind"]
  | "ship_for_sellers"
  | "incoming"

export type PartnerOrdersListInput = Omit<ListPartnerOrdersWorkflowInput, "kind"> & {
  kind: PartnerOrdersListKind
  /** The client renders the extra rows (`?extras=true`); see listPartnerOrders. */
  extras?: boolean
}

/** Which extra rows (lib/partner-order-extras.ts) each kind of list holds. */
export const EXTRAS_FOR: Partial<Record<PartnerOrdersListKind, ExtraOrderKind[]>> = {
  all: ["dropship", "incoming", "design_draft"],
  design: ["design_draft"],
  ship_for_sellers: ["dropship"],
  incoming: ["incoming"],
}

async function loadExtras(
  container: any,
  input: PartnerOrdersListInput,
  kinds: ExtraOrderKind[]
) {
  const ids = await listPartnerWorkOrderIds(container, input.partnerId!)
  const rows = await loadExtraOrderRows(container, {
    partnerId: input.partnerId!,
    kinds,
    inventoryWorkOrderIds: ids.inventory,
    designWorkOrderIds: ids.design,
  })
  return rows.filter((r) => matchesQ(r, input.baseFilters?.q))
}

async function listTagged(
  container: any,
  input: ListPartnerOrdersWorkflowInput
): Promise<Page> {
  const page = await listPartnerOrdersUntagged(container, input)
  const ids =
    input.kind === "all" && input.partnerId
      ? await listPartnerWorkOrderIds(container, input.partnerId)
      : { design: [], inventory: [] }
  const tagged = tagOrderKinds(page.orders, input.kind, ids)
  const priced = await withOwnCurrency(container, tagged)
  return { ...page, orders: await withOrderPay(container, input.partnerId, priced) }
}

export type PartnerOrderRowKind = "retail" | "design" | "inventory"

/**
 * PURE: stamp each row with `order_kind`, so a client showing every kind in
 * one list (the partner apps' Orders tab, `kind=all`) can label and filter a
 * row without guessing from which fields happen to be empty. A single-kind
 * page is that kind; on `all`, a row is a work order when the partner's
 * work-order ids name it, else a sale from the partner's channel.
 */
export function tagOrderKinds(
  orders: any[],
  kind: ListPartnerOrdersWorkflowInput["kind"],
  ids: { design: string[]; inventory: string[] }
): any[] {
  const design = new Set(ids.design)
  const inventory = new Set(ids.inventory)
  return (orders ?? []).map((order) => {
    let orderKind: PartnerOrderRowKind
    if (kind === "retail" || kind === "design" || kind === "inventory") {
      orderKind = kind
    } else if (inventory.has(order?.id)) {
      orderKind = "inventory"
    } else if (design.has(order?.id)) {
      orderKind = "design"
    } else {
      orderKind = "retail"
    }
    return { ...order, order_kind: orderKind }
  })
}

async function listPartnerOrdersUntagged(
  container: any,
  input: ListPartnerOrdersWorkflowInput
): Promise<Page> {
  if (!workOrderReadsEnabled() || input.kind === "retail" || !input.partnerId) {
    const { result } = await listPartnerOrdersWorkflow(container).run({ input })
    return result as Page
  }

  const ids = await listPartnerWorkOrderIds(container, input.partnerId)

  if (input.kind === "design" || input.kind === "inventory") {
    const page = await listWorkOrdersPage(container, {
      ids: ids[input.kind],
      baseFilters: input.baseFilters,
      order: input.order,
      skip: input.skip,
      take: input.take,
    })
    return {
      orders: await attachWorkOrderDesignSummaries(container, page.orders),
      count: page.count,
      offset: input.skip,
      limit: input.take,
    }
  }

  // kind=all
  const window = input.skip + input.take
  const { result: retail } = await listPartnerOrdersWorkflow(container).run({
    input: { ...input, kind: "retail", skip: 0, take: window },
  })
  const work = await listWorkOrdersPage(container, {
    ids: [...ids.design, ...ids.inventory],
    baseFilters: input.baseFilters,
    order: input.order,
    skip: 0,
    take: window,
  })
  const workRows = await attachWorkOrderDesignSummaries(container, work.orders)
  const merged = mergeByOrder(
    [...((retail as Page)?.orders ?? []), ...workRows],
    input.order
  ).slice(input.skip, input.skip + input.take)

  return {
    orders: merged,
    count: ((retail as Page)?.count ?? 0) + work.count,
    offset: input.skip,
    limit: input.take,
  }
}

/** PURE: sort rows from both sources by the requested order (newest first by default). */
export function mergeByOrder(
  rows: any[],
  order: Record<string, "ASC" | "DESC"> | undefined
): any[] {
  const [key, dir] = Object.entries(order ?? {})[0] ?? ["created_at", "DESC"]
  const val = (r: any) => {
    const v = r?.[key]
    if (v == null) return null
    const t = key.endsWith("_at") ? new Date(v).getTime() : v
    return typeof t === "number" && Number.isNaN(t) ? null : t
  }
  const sign = dir === "ASC" ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = val(a)
    const y = val(b)
    if (x === y) return String(a?.id).localeCompare(String(b?.id))
    if (x == null) return 1
    if (y == null) return -1
    return (x < y ? -1 : 1) * sign
  })
}

/**
 * The `designs` summary the partner table shows beside a work order — read from
 * the typed `items[].design_id`, which a work-order line always carries, instead
 * of the mirror's run link + metadata fallback.
 */
export async function attachWorkOrderDesignSummaries(container: any, orders: any[]): Promise<any[]> {
  const idsByOrder = new Map<string, string[]>()
  const all = new Set<string>()
  for (const o of orders) {
    const ids = Array.from(
      new Set((o?.items ?? []).map((i: any) => i?.design_id).filter(Boolean))
    ) as string[]
    if (ids.length) {
      idsByOrder.set(o.id, ids)
      ids.forEach((id) => all.add(id))
    }
  }
  if (!all.size) return orders

  let designs: any[] = []
  try {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "design",
      fields: ["id", "name", "media_files", "moodboard", "metadata"],
      filters: { id: [...all] },
    })
    designs = data ?? []
  } catch {
    // The table renders without pictures rather than failing the list.
    return orders
  }
  const byId = new Map(designs.map((d: any) => [String(d.id), d]))
  return orders.map((o) => {
    const summaries = (idsByOrder.get(o.id) ?? [])
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((d: any) => ({ id: String(d.id), name: d.name ?? null, thumbnail: resolveDesignThumbnail(d) }))
    return summaries.length ? { ...o, designs: summaries } : o
  })
}
