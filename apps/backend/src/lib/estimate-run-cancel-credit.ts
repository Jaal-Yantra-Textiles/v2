/**
 * #3125 hardening — JYT cancels the maker's run of an accepted estimate.
 *
 * Before this, nothing happened to the producer's bill: the job stayed `sent`
 * and the bill "paid", so the producer (or a house store's ledger) kept paying
 * for pieces never made. Now, once per job:
 *
 *  - the job leaves `sent` (conditional update: two paths, one write);
 *  - the UNMADE share of the job comes off the bill as a `run_cancelled`
 *    credit (pay what was made, #3095/#3110: pieces produced or arrived stay
 *    paid);
 *  - money the producer paid beyond what the bill now owes shows as refund
 *    due (the admin is told, as for a declined job);
 *  - a house store's ledger gets the difference back (`reconcileHouseBill`).
 *
 * A maker DECLINING is not handled here: `releaseDeclinedEstimateRun` already
 * credits that job and reopens the request.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { billRefundDue, nextBillStatus } from "../modules/inventory_orders/lib/purchase-bill"
import { inspectionToReturn } from "../modules/inventory_orders/lib/inspection-fee"
import { jobPattern, jobPiecesAmount } from "../modules/inventory_orders/lib/sample-price"
import { PRODUCTION_RUNS_MODULE } from "../modules/production_runs"
import { ESTIMATE_RUN_SOURCE } from "../workflows/design-inquiries/estimate-job-constants"
import { runJobShare } from "./estimate-job-share"
import { reconcileHouseBill } from "./house-ledger"
import { alertAdmin } from "./payments/purchase-bill-payu"

export const MAKER_DECLINED_REASON = "The maker declined the job"

/** PURE — the job amount that comes off when its run is cancelled with `made` of `quantity` pieces done. */
export function unmadeCredit(amount: number, quantity: number | null | undefined, made: number | null | undefined): number {
  const a = Number(amount) || 0
  const q = Number(quantity) || 0
  const m = Math.max(0, Number(made) || 0)
  if (a <= 0) return 0
  if (q <= 0) return m > 0 ? 0 : Math.round(a)
  return Math.round((a * Math.max(0, q - m)) / q)
}

export type CancelCreditResult = { job_id: string; bill_id: string; credit: number; refund_due: number; house_delta: number }

/**
 * Credit the jobs of a cancelled run (the run itself, or the maker runs under
 * a cancelled producer run). Safe to call again: a job already out of `sent`
 * is skipped.
 */
export async function creditCancelledEstimateRun(container: any, runId: string, reason?: string | null): Promise<CancelCreditResult[]> {
  if (reason === MAKER_DECLINED_REASON) return []
  const runs: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)

  const run: any = await runs.retrieveProductionRun(runId).catch(() => null)
  if (!run) return []
  const { data: children } = await query.graph({
    entity: "production_runs",
    fields: ["id"],
    filters: { parent_run_id: run.id },
  })
  const candidates: any[] = [run]
  for (const c of (children ?? []) as any[]) {
    const child = await runs.retrieveProductionRun(c.id).catch(() => null)
    if (child) candidates.push(child)
  }

  const out: CancelCreditResult[] = []
  for (const r of candidates) {
    const meta = r.metadata ?? {}
    if (r.status !== "cancelled" || meta.source !== ESTIMATE_RUN_SOURCE || !meta.purchase_bill_job_id) continue
    if (r.cancelled_reason === MAKER_DECLINED_REASON) continue
    // Work has started, so a sample's pattern is made: it is paid, and not given back.
    const started = !!r.started_at
    const won = await pg.raw(
      `update inventory_purchase_bill_job set status = 'cancelled', updated_at = now(),
              pattern_kept_at = case when ? and pattern_amount > 0 then now() end
        where id = ? and status = 'sent' and deleted_at is null
          and (production_run_id is null or production_run_id = ?)
        returning id, bill_id, amount, quantity, maker_amount, pattern_amount, pattern_kept_at, inspection_amount, inspected_at`,
      [started, meta.purchase_bill_job_id, r.id]
    )
    const job = (won?.rows ?? [])[0]
    if (!job) continue
    const made = Math.max(Number(r.produced_quantity) || 0, Number(r.arrived_quantity) || 0)
    // After a maker swap this run covers only part of the job: credit only its part.
    const kept = job.pattern_kept_at ? jobPattern(job) : 0
    const work = started
      ? unmadeCredit(jobPiecesAmount(job) * runJobShare(r, job), r.quantity, made)
      : unmadeCredit(Number(job.amount) * runJobShare(r, job), r.quantity, made)
    // On the same credit: the job left `sent` above, so it comes back once.
    const inspection = inspectionToReturn(job)
    const credit = work + inspection
    if (credit > 0) {
      await bills.createPurchaseBillAdjustments({
        bill_id: job.bill_id,
        kind: "credit",
        reason: "run_cancelled",
        amount: credit,
        purchase_bill_job_id: job.id,
        notes: `JYT cancelled the maker's run ${r.id}${made ? ` after ${made} of ${r.quantity} pieces` : " before anything was made"}${inspection ? `. ₹${inspection} of it is JYT's inspection, which was not done` : ""}`,
      })
    }
    const bill: any = await bills.retrievePurchaseBill(job.bill_id, { relations: ["payments", "adjustments"] })
    await bills.updatePurchaseBills({ id: bill.id, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) })
    const refundDue = billRefundDue(bill, bill.payments ?? [], bill.adjustments ?? [])
    if (refundDue > 0) {
      await alertAdmin(
        container,
        "Refund due: a maker's run was cancelled",
        `Run ${r.id} was cancelled. Bill ${bill.id} now owes the producer ₹${refundDue}. Send it back and record the refund on the bill.`
      )
    }
    if (kept > 0) {
      await alertAdmin(
        container,
        "A sample was cancelled after its pattern was made",
        `Run ${r.id}: the pattern (₹${kept}) stays on bill ${bill.id} and is the maker's. Pay it with a payout for that run.`
      )
    }
    const house = await reconcileHouseBill(container, bill.id)
    out.push({ job_id: job.id, bill_id: bill.id, credit, refund_due: refundDue, house_delta: house?.delta ?? 0 })
  }
  return out
}
