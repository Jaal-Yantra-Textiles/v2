import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../../modules/inventory_orders"
import { viewInspection } from "../../../../modules/inventory_orders/lib/inspection-fee"
import { fabricsOnJob } from "../../../../modules/inventory_orders/lib/fabric-pieces"
import { ownFabricOnJob, ownFabricView } from "../../../../modules/inventory_orders/lib/own-fabric"
import { samplePriceOnJob } from "../../../../modules/inventory_orders/lib/sample-price"
import { billPaidByCredit,
  billPaidSoFar,
  billWaivedSoFar,
  billRefundDue,
  nextBillStep,
} from "../../../../modules/inventory_orders/lib/purchase-bill"
import {
  MAKER_PAYOUT_HOLD_MESSAGE,
  MAX_REWORK_TRIES,
  EstimateJobState,
  balanceHeldForQualityCheck,
  estimateJobState,
  jobCommission,
  jobNetAmount,
  makerOwedOnJob,
  makerPayoutHold,
  reworkCount,
} from "../../../../modules/inventory_orders/lib/purchase-bill-job"
import {
  FAILURE_REPORT_HOLD,
  FAILURE_REPORT_HOLD_MESSAGE,
  isDecidedPayout,
  openProducerReports,
} from "../../../../workflows/payment_submissions/lib/failure-report-hold"
import { runJobShare } from "../../../../lib/estimate-job-share"
import { faultAnswerBy } from "../../../../lib/sample-fault-ask"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../../modules/payment_submissions"
import { PRODUCTION_RUNS_MODULE } from "../../../../modules/production_runs"

/**
 * #2753 QC — a maker's estimate job as JYT sees it: where it stands, the
 * producer's bill, every check decision, and what (if anything) holds the
 * maker's payout. One shape for the admin list, the detail and the MCP tools.
 */

export type { EstimateJobState }

const real = (id: string | null | undefined) => (id && id !== "claiming" ? id : null)

async function shape(container: any, jobs: any[]) {
  if (!jobs.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const partnerIds = [...new Set(jobs.flatMap((j) => [j.maker_partner_id, j.bill?.buyer_partner_id]).filter(Boolean))]
  const designIds = [...new Set(jobs.map((j) => j.design_id).filter(Boolean))]
  const runIds = [...new Set(jobs.map((j) => j.production_run_id).filter(Boolean))]
  const names = new Map<string, string>()
  if (partnerIds.length) {
    const { data } = await query.graph({ entity: "partners", fields: ["id", "name"], filters: { id: partnerIds } })
    for (const p of data ?? []) names.set(p.id, p.name)
  }
  const designs = new Map<string, string>()
  if (designIds.length) {
    const { data } = await query.graph({ entity: "design", fields: ["id", "name"], filters: { id: designIds } })
    for (const d of data ?? []) designs.set(d.id, d.name)
  }
  const runs = new Map<string, any>()
  if (runIds.length) {
    const rows = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns({ id: runIds })
    for (const r of rows) runs.set(r.id, r)
  }
  const payouts = new Map<string, any[]>()
  if (designIds.length && runIds.length) {
    const items: any[] = await (container.resolve(PAYMENT_SUBMISSIONS_MODULE) as any).listPaymentSubmissionItems(
      { design_id: designIds },
      { relations: ["submission"] }
    )
    for (const item of items) {
      for (const runId of item?.production_run_ids ?? []) {
        if (!runs.has(runId)) continue
        const list = payouts.get(runId) ?? []
        list.push({ id: item.submission?.id, status: item.submission?.status, total_amount: Number(item.submission?.total_amount ?? 0) })
        payouts.set(runId, list)
      }
    }
  }

  const reports = await openProducerReports(container, runIds)

  return jobs.map((j) => {
    const owed = makerOwedOnJob(j, (j.checks ?? []).filter(Boolean))
    const bill = j.bill ?? {}
    const payments = (bill.payments ?? []).filter(Boolean)
    const adjustments = (bill.adjustments ?? []).filter(Boolean)
    const checks = (j.checks ?? []).filter(Boolean).sort((a: any, b: any) => +new Date(a.created_at) - +new Date(b.created_at))
    const due = bill.id ? nextBillStep(bill, payments, adjustments) : null
    const open = payments.find((p: any) => p.status === "pending") ?? null
    const run = runs.get(j.production_run_id)
    const hold = makerPayoutHold(j, bill)
    const decided = (payouts.get(j.production_run_id) ?? []).some((p) => isDecidedPayout(p.status))
    // Named first: it is the one of the two the maker can end, by redoing the pieces.
    const reportHold = !decided && hold !== "job_cancelled" && reports.has(j.production_run_id)
    return {
      id: j.id,
      state: estimateJobState(j),
      design: { id: j.design_id, name: designs.get(j.design_id) ?? null },
      producer: { id: bill.buyer_partner_id ?? null, name: names.get(bill.buyer_partner_id) ?? null },
      maker: { id: j.maker_partner_id, name: names.get(j.maker_partner_id) ?? null },
      quantity: Number(j.quantity),
      amount: Number(j.amount),
      // After a swap the job's maker is the new one, owed only for the pieces
      // their run covers — the same share the payout cap uses.
      maker_owed: Math.round((owed.fixed + owed.pieces * (run ? runJobShare(run, j) : 1)) * 100) / 100,
      // #2791 — JYT's share of the work, off the maker's pay (null rate = older job, no share).
      commission_bps: j.commission_bps ?? null,
      // Never on the maker's own fabric.
      jyt_commission: jobCommission(Math.max(0, jobNetAmount(j.amount, checks) - (ownFabricOnJob(j)?.amount ?? 0)), j.commission_bps),
      /** A sample's price in its parts; null on every other job. */
      sample_price: samplePriceOnJob(j),
      /** JYT's paid inspection: its price, since when we owe the report, and the reports. Null without one. */
      inspection: viewInspection(j),
      /** The maker's own fabric, inside `amount`. */
      own_fabric: ownFabricView(j),
      /** A sample made in several fabrics: each one, and whether its pieces passed. Null on every other job. */
      fabrics: fabricsOnJob(j, checks),
      maker_run: run
        ? { id: run.id, status: run.status, producer_run_id: run.parent_run_id ?? null, swapped_from_run_id: run.metadata?.swapped_from_run_id ?? null }
        : null,
      quality_check_task_id: real(j.quality_check_task_id),
      rework_task_id: j.rework_task_id ?? null,
      quality_checked_at: j.quality_checked_at ?? null,
      reworks_used: reworkCount(checks),
      reworks_allowed: MAX_REWORK_TRIES,
      /** A failed sample: is it the maker's mistake? `not_told` = our email did not reach them, so their time has not started. */
      fault: j.fault_check_id
        ? {
            check_id: j.fault_check_id,
            waiting_for: j.fault_with_jyt_at ? ("jyt" as const) : j.fault_told_at ? ("maker" as const) : ("not_told" as const),
            told_at: j.fault_told_at ?? null,
            answer_by: j.fault_with_jyt_at ? null : faultAnswerBy(j.fault_told_at),
            with_jyt_since: j.fault_with_jyt_at ?? null,
          }
        : null,
      checks: checks.map((c: any) => ({
        id: c.id,
        result: c.result,
        outcome: c.outcome ?? null,
        credit_amount: c.credit_amount != null ? Number(c.credit_amount) : null,
        failed_fabrics: c.failed_fabrics ?? null,
        failed_remedy: c.failed_remedy ?? null,
        notes: c.notes ?? null,
        photos: c.photos ?? null,
        decided_by: c.decided_by ?? null,
        decided_by_type: c.decided_by_type,
        stock_moves: c.stock_moves ?? null,
        fault_answer: c.fault_answer ?? null,
        fault_answer_note: c.fault_answer_note ?? null,
        fault_answered_at: c.fault_answered_at ?? null,
        fault_decision: c.fault_decision ?? null,
        fault_decision_reason: c.fault_decision_reason ?? null,
        fault_decided_by: c.fault_decided_by ?? null,
        fault_decided_at: c.fault_decided_at ?? null,
        created_at: c.created_at,
      })),
      bill: bill.id
        ? {
            id: bill.id,
            status: bill.status,
            /** Founder 2026-12-28 — the producer's transit-loss credit covers it: nothing to pay. */
            paid_by_credit: billPaidByCredit(bill, payments, adjustments),
            payment_mode: bill.payment_mode,
            total: Number(bill.total),
            paid: billPaidSoFar(payments),
            waived: billWaivedSoFar(payments),
            due_now: due,
            balance_on_hold: due?.kind === "balance" && balanceHeldForQualityCheck([j], bill),
            refund_due: billRefundDue(bill, payments, adjustments),
            open_link: open
              ? { payment_id: open.id, kind: open.kind, amount: Number(open.amount), url: open.payu_link ?? null, created_at: open.created_at }
              : null,
          }
        : null,
      payout_hold: reportHold
        ? { reason: FAILURE_REPORT_HOLD, message: FAILURE_REPORT_HOLD_MESSAGE }
        : hold ? { reason: hold, message: MAKER_PAYOUT_HOLD_MESSAGE[hold] } : null,
      payouts: (run && payouts.get(run.id)) || [],
      created_at: j.created_at,
    }
  })
}

const RELATIONS = ["bill", "bill.payments", "bill.adjustments", "checks"]

export async function readEstimateJob(container: any, jobId: string) {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const [job] = await bills.listPurchaseBillJobs({ id: jobId }, { relations: RELATIONS, take: 1 })
  if (!job) return null
  return (await shape(container, [job]))[0]
}

export async function listEstimateJobs(
  container: any,
  filters: { state?: EstimateJobState; buyer_partner_id?: string; maker_partner_id?: string; limit?: number }
) {
  const bills: any = container.resolve(ORDER_INVENTORY_MODULE)
  const where: Record<string, unknown> = {}
  if (filters.maker_partner_id) where.maker_partner_id = filters.maker_partner_id
  const rows: any[] = await bills.listPurchaseBillJobs(where, { relations: RELATIONS, order: { created_at: "DESC" }, take: 500 })
  const picked = rows
    .filter((j) => !filters.buyer_partner_id || j.bill?.buyer_partner_id === filters.buyer_partner_id)
    .filter((j) => !filters.state || estimateJobState(j) === filters.state)
    .slice(0, filters.limit ?? 50)
  return shape(container, picked)
}
