/**
 * @route GET /admin/production-runs/:id/material-loans
 * @scope admin
 *
 * Material ON LOAN to this run (#2719): every material transfer that names the
 * run, with what is left of it and the return trip drafted for the leftover.
 *
 * One read for the run page's "Material on loan" section, so the screen shows
 * the same balance the return draft was sized from rather than recomputing it.
 *
 * Success: 200 -> { material_loans, suggested_to_location_id }
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../../../../modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import { readRunAppliedUse, readRunLoans } from "../../../../../lib/material-loans"
import { loanBalances } from "../../../../../workflows/inventory-transfers/lib/material-loan"
import { resolvePartnerLocation } from "../../../../../workflows/production-runs/lib/partner-location"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const runId = req.params.id
  const runService: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const [run] = await runService.listProductionRuns({ id: runId }, { take: 1 })
  if (!run) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} not found`)
  }

  const { loans, returns } = await readRunLoans(req.scope, runId)
  const { usedByKey } = loans.length
    ? await readRunAppliedUse(req.scope, runId)
    : { usedByKey: {} }
  const balanceById = new Map(loanBalances(loans, usedByKey).map((b) => [b.loan_id, b]))

  // Item names, so the screen says "Indigo dye" rather than an iitem_ id.
  const itemIds = Array.from(
    new Set(loans.map((l) => l.inventory_item_id).filter(Boolean) as string[])
  )
  const itemById = new Map<string, { id: string; title: string | null; sku: string | null }>()
  if (itemIds.length) {
    const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "inventory_item",
      fields: ["id", "title", "sku"],
      filters: { id: itemIds },
    })
    for (const it of (data || []) as any[]) {
      itemById.set(it.id, { id: it.id, title: it.title ?? null, sku: it.sku ?? null })
    }
  }

  // The full rows (notes, timestamps) for loans and their returns.
  const service: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  const ids = [...loans.map((l) => l.id), ...returns.map((r) => r.id)]
  const rows = ids.length
    ? ((await service.listGoodsTransfers({ id: ids }, { take: null })) as any[])
    : []
  const rowById = new Map(rows.map((r) => [r.id, r]))

  const material_loans = loans
    .map((l) => {
      const row = rowById.get(l.id) ?? l
      const b = balanceById.get(l.id)
      return {
        ...row,
        inventory_item: l.inventory_item_id ? itemById.get(l.inventory_item_id) ?? null : null,
        // Null until the loan is counted in: nothing is at the far end yet.
        balance: b ? { received: b.received, used: b.used, left: b.left } : null,
        returns: returns
          .filter((r) => r.returns_transfer_id === l.id)
          .map((r) => rowById.get(r.id) ?? r),
      }
    })
    .sort((a: any, b: any) =>
      String(b.created_at ?? "").localeCompare(String(a.created_at ?? ""))
    )

  // Where a new loan most likely goes: the run partner's own warehouse.
  const resolved: any = await resolvePartnerLocation(req.scope, run.partner_id).catch(
    () => null
  )

  res.json({
    material_loans,
    suggested_to_location_id: resolved?.location_id ?? null,
  })
}
