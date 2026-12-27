import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { CONSUMPTION_LOG_MODULE } from "../modules/consumption_log"
import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import {
  APPLIED_AT_KEY,
  APPLIED_LOCATION_KEY,
} from "../workflows/consumption-logs/lib/apply-to-inventory"
import { materialKey } from "../workflows/production-runs/lib/run-material-reservations"
import {
  loanBalances,
  planLoanReturns,
  type LoanBalance,
  type LoanReturnPlan,
  type LoanRow,
  type ReturnRow,
} from "../workflows/inventory-transfers/lib/material-loan"
import { readSupplierDeliveryLoans } from "./supplier-delivery-loans"

/**
 * What a run has really taken off each shelf, and which shelves it has used
 * at all. Read from APPLIED consumption only — a logged-but-unapplied line has
 * not moved stock, so it has not used up any of a loan.
 *
 * `inventory_applied_quantity` is the truth; logs applied before that column
 * existed fall back to their logged quantity when it was a plain total.
 */
export const readRunAppliedUse = async (
  container: MedusaContainer,
  productionRunId: string
): Promise<{ usedByKey: Record<string, number>; appliedKeys: Set<string> }> => {
  const consumptionService: any = container.resolve(CONSUMPTION_LOG_MODULE)
  const [logs] = await consumptionService.listAndCountConsumptionLogs(
    { production_run_id: productionRunId, is_committed: true },
    { take: null }
  )
  const usedByKey: Record<string, number> = {}
  const appliedKeys = new Set<string>()
  for (const l of (logs || []) as any[]) {
    const at = l.inventory_applied_at ?? l.metadata?.[APPLIED_AT_KEY]
    const loc = l.inventory_applied_location_id ?? l.metadata?.[APPLIED_LOCATION_KEY]
    if (!at || !loc || !l.inventory_item_id) continue
    const key = materialKey(l.inventory_item_id, loc)
    appliedKeys.add(key)
    const qty =
      l.inventory_applied_quantity ??
      (l.quantity_basis === "per_piece" ? null : l.quantity)
    if (qty !== null && qty !== undefined) {
      usedByKey[key] = (usedByKey[key] ?? 0) + Number(qty)
    }
  }
  return { usedByKey, appliedKeys }
}

/** The run's loans (as `LoanRow`s) and any returns already drafted for them. */
export const readRunLoans = async (
  container: MedusaContainer,
  productionRunId: string
): Promise<{ loans: LoanRow[]; returns: ReturnRow[] }> => {
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const loans = (await service.listGoodsTransfers(
    { for_production_run_id: productionRunId },
    { take: null }
  )) as any[]
  // #3062 slice 3 — material a supplier delivered straight to this run's
  // maker is held for the run the same way. Never sent back (no return rows).
  const supplierLoans: LoanRow[] = (await readSupplierDeliveryLoans(container, [productionRunId])).map((l) => ({
    id: l.id,
    inventory_item_id: l.inventory_item_id,
    from_location_id: l.from_location_id,
    to_location_id: l.to_location_id,
    quantity: l.quantity,
    received_quantity: l.received_quantity,
    received_at: l.received_at,
    status: l.status,
    return_to_origin: false,
  }))
  if (!loans.length) {
    return { loans: supplierLoans, returns: [] }
  }
  const returns = (await service.listGoodsTransfers(
    { returns_transfer_id: loans.map((l) => l.id) },
    { take: null }
  )) as any[]
  return {
    loans: loans.map((l): LoanRow => ({
      id: l.id,
      inventory_item_id: l.inventory_item_id ?? null,
      from_location_id: l.from_location_id,
      to_location_id: l.to_location_id ?? null,
      quantity: l.quantity ?? null,
      received_quantity: l.received_quantity ?? null,
      received_at: l.received_at ?? null,
      status: l.status ?? null,
      return_to_origin: Boolean(l.return_to_origin),
    })).concat(supplierLoans),
    returns: returns.map((r) => ({
      id: r.id,
      returns_transfer_id: r.returns_transfer_id ?? null,
      quantity: r.quantity ?? null,
      status: r.status ?? null,
    })),
  }
}

export const readRunLoanBalances = async (
  container: MedusaContainer,
  productionRunId: string
): Promise<LoanBalance[]> => {
  const { loans } = await readRunLoans(container, productionRunId)
  if (!loans.length) return []
  const { usedByKey } = await readRunAppliedUse(container, productionRunId)
  return loanBalances(loans, usedByKey)
}

export type LoanReturnSyncResult = {
  production_run_id: string
  status: string | null
  balances: LoanBalance[]
  plan: LoanReturnPlan
  created_ids: string[]
}

/**
 * Bring a finished run's leftover loans home — as DRAFT transfers.
 *
 * A reconciler like the material hold: re-run after completion, cancellation
 * and every consumption apply, it reads the current state and corrects the
 * draft. Nothing moves until somebody counts the return in at the origin.
 */
export const syncLoanReturns = async (
  container: MedusaContainer,
  productionRunId: string
): Promise<LoanReturnSyncResult> => {
  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)

  const run = await runService.retrieveProductionRun(productionRunId)
  const status: string | null = run?.status ?? null

  const { loans, returns } = await readRunLoans(container, productionRunId)
  const empty: LoanReturnPlan = { create: [], update: [], cancel: [] }
  if (!loans.length) {
    return { production_run_id: productionRunId, status, balances: [], plan: empty, created_ids: [] }
  }

  const { usedByKey } = await readRunAppliedUse(container, productionRunId)
  const balances = loanBalances(loans, usedByKey)
  const plan = planLoanReturns({ runStatus: status, balances, existingReturns: returns })

  const createdIds: string[] = []
  for (const c of plan.create) {
    const b = balances.find((x) => x.loan_id === c.loan_id)
    const row = await service.createGoodsTransfers({
      // Null for the same reason as any material hop — see classifyTransfer.
      production_run_id: null,
      inventory_item_id: c.inventory_item_id,
      design_id: null,
      quantity: c.quantity,
      from_location_id: c.from_location_id,
      to_location_id: c.to_location_id,
      reason: "stock",
      // DRAFT: nobody has packed it yet. Receiving it at the origin is what
      // moves the stock, exactly like any other material transfer.
      status: "draft",
      returns_transfer_id: c.loan_id,
      return_to_origin: false,
      notes: `Leftover of loan ${c.loan_id} for run ${productionRunId}: received ${
        b?.received ?? "?"
      }, used ${b?.used ?? "?"}, returning ${c.quantity}.`,
      metadata: { kind: "material", loan_return: true },
    })
    createdIds.push((Array.isArray(row) ? row[0] : row)?.id)
  }
  for (const u of plan.update) {
    await service.updateGoodsTransfers({ id: u.id, quantity: u.quantity })
  }
  for (const c of plan.cancel) {
    await service.updateGoodsTransfers({ id: c.id, status: "cancelled" })
  }

  return { production_run_id: productionRunId, status, balances, plan, created_ids: createdIds }
}

export const syncLoanReturnsSafely = async (
  container: MedusaContainer,
  productionRunId: string,
  origin: string
): Promise<LoanReturnSyncResult | null> => {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const result = await syncLoanReturns(container, productionRunId)
    const p = result.plan
    if (p.create.length || p.update.length || p.cancel.length) {
      logger.info(
        `[material-loan] ${productionRunId} (${origin}, ${result.status}): ${p.create.length} return(s) drafted, ${p.update.length} resized, ${p.cancel.length} cancelled`
      )
    }
    return result
  } catch (e: any) {
    logger.error(`[material-loan] ${productionRunId} (${origin}) failed: ${e?.message ?? e}`)
    return null
  }
}
