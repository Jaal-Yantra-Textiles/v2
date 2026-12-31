import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { APPROVAL_FALLBACK_CURRENCY, resolveApprovalCurrency } from "../../workflows/production-runs/approval-pricing"

/**
 * The currency a work order's money is really in.
 *
 * 🔴 The unified copy of a work order (core order / `work_order` row) is
 * stamped with the HOUSE store's default when the source did not name a
 * currency at that moment. That default is EUR, so partners read a ₹16,000
 * inventory order as €16,000. The amounts are the source record's, so the
 * currency must be too: the inventory order's `currency_code`, or the run's
 * `cost_currency` (then its design's, the same rule approval prices by).
 */

type Row = Record<string, any>

const list = (v: unknown): string[] => (Array.isArray(v) ? v : v ? [v] : []).map(String)

/** The runs a design work order carries. */
export const runIdsOf = (row: Row): string[] => {
  const m = row.metadata ?? {}
  const many = list(m.production_run_ids)
  return many.length ? many : list(m.production_run_id ?? m.legacy_id)
}

/** PURE: one currency for the runs on an order, or null when they do not agree. */
export function runsCurrency(
  runs: Array<{ cost_currency?: string | null; design_id?: string | null }>,
  designCurrency: Map<string, string | null | undefined>
): string | null {
  const all = new Set(
    runs.map((r) =>
      resolveApprovalCurrency({
        runCurrency: r.cost_currency,
        designCurrency: r.design_id ? designCurrency.get(r.design_id) : null,
      })
    )
  )
  return all.size === 1 ? [...all][0] : null
}

/**
 * The currency each run's money is in (run, then its design, then INR), by run
 * id. For anything that PAYS: a run that cannot be read throws, it is never
 * guessed. Ids that name no run are absent from the map.
 */
export async function currencyByRun(
  container: any,
  runs: Array<string | { id: string; cost_currency?: string | null; design_id?: string | null }>
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!runs.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const read = async (entity: string, fields: string[], ids: string[]): Promise<Row[]> => {
    if (!ids.length) return []
    const { data } = await query.graph({ entity, fields, filters: { id: [...new Set(ids)] } })
    return data ?? []
  }
  const loaded = runs.filter((r): r is Exclude<typeof r, string> => typeof r !== "string") as Row[]
  const rows = [
    ...loaded,
    ...(await read("production_runs", ["id", "cost_currency", "design_id"], runs.filter((r): r is string => typeof r === "string"))),
  ]
  const designs = await read(
    "design",
    ["id", "cost_currency"],
    rows.filter((r) => !r.cost_currency && r.design_id).map((r) => String(r.design_id))
  )
  const designCurrency = new Map(designs.map((d) => [d.id, d.cost_currency]))
  for (const r of rows) {
    out.set(
      String(r.id),
      resolveApprovalCurrency({
        runCurrency: r.cost_currency,
        designCurrency: r.design_id ? designCurrency.get(r.design_id) : null,
      })
    )
  }
  return out
}

/** One run already in hand. */
export async function currencyOfRun(
  container: any,
  run: { id: string; cost_currency?: string | null; design_id?: string | null }
): Promise<string> {
  return (await currencyByRun(container, [run])).get(String(run.id)) as string
}

/**
 * Rows need `order_kind` and `metadata`. Retail rows, and any row whose source
 * cannot be read, come back as they were.
 */
export async function withOwnCurrency<T extends Row>(container: any, rows: T[]): Promise<T[]> {
  const inventoryIds = rows
    .filter((r) => r.order_kind === "inventory")
    .flatMap((r) => list(r.metadata?.legacy_id))
  const runIds = rows.filter((r) => r.order_kind === "design").flatMap(runIdsOf)
  if (!inventoryIds.length && !runIds.length) return rows

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const read = async (entity: string, fields: string[], ids: string[]): Promise<Row[]> => {
    if (!ids.length) return []
    const { data } = await query.graph({ entity, fields, filters: { id: [...new Set(ids)] } })
    return data ?? []
  }

  try {
    const [inventoryOrders, runs] = await Promise.all([
      read("inventory_orders", ["id", "currency_code"], inventoryIds),
      read("production_runs", ["id", "cost_currency", "design_id"], runIds),
    ])
    const designs = await read(
      "design",
      ["id", "cost_currency"],
      runs.filter((r) => !r.cost_currency && r.design_id).map((r) => r.design_id)
    )
    const inventoryCurrency = new Map(inventoryOrders.map((o) => [o.id, o.currency_code]))
    const designCurrency = new Map(designs.map((d) => [d.id, d.cost_currency]))
    const runById = new Map(runs.map((r) => [r.id, r]))

    return rows.map((row) => {
      const own =
        row.order_kind === "inventory"
          ? inventoryCurrency.get(row.metadata?.legacy_id)
          : row.order_kind === "design"
            ? runsCurrency(
                runIdsOf(row).flatMap((id) => runById.get(id) ?? []) as Row[],
                designCurrency
              )
            : null
      return own ? { ...row, currency_code: String(own).toLowerCase() } : row
    })
  } catch (e: any) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`[work-orders] could not read the orders' own currency: ${e?.message}`)
    return rows
  }
}

/**
 * The currency to stamp on a NEW unified copy: its source's own, by the same
 * rule the partner reads use. Never the house store's default. `known` is
 * false when the source could not be read, or its runs do not agree; the copy
 * is then stamped in rupees, which is what our work is costed in.
 */
export async function currencyForNewCopy(
  container: any,
  source: { kind: "inventory"; id: string } | { kind: "design"; runIds: string[] }
): Promise<{ currencyCode: string; known: boolean }> {
  const [row] = await withOwnCurrency(container, [
    {
      order_kind: source.kind,
      metadata: source.kind === "inventory" ? { legacy_id: source.id } : { production_run_ids: source.runIds },
      currency_code: null as string | null,
    },
  ])
  return { currencyCode: row.currency_code || APPROVAL_FALLBACK_CURRENCY, known: !!row.currency_code }
}
