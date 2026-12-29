import type { MedusaContainer } from "@medusajs/framework/types"

import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"
import { isBlockingFailure } from "./run-retention"

/**
 * While a producer's report of failed pieces is open, the maker's final
 * payment for that job waits (founder, 2026-12-29). It ends when the maker
 * finishes the rework, or staff settle or waive the report. A payout already
 * approved or paid is never touched: that report follows the older rule, what
 * is owed is recorded as a credit.
 *
 * It cannot be used to hold pay for good: a report can only be made for 7
 * days after the pass (`producer-failure-report`), and staff can close it.
 */
export const FAILURE_REPORT_HOLD = "failure_report_open" as const

export const FAILURE_REPORT_HOLD_MESSAGE =
  "the producer reported failed pieces and the report is still open. It is released when the maker finishes the rework, or staff settle or waive the report"

type ReportLike = {
  status?: string | null
  fault?: string | null
  metadata?: Record<string, any> | null
}

/** PURE: a producer's report that is not settled yet. */
export const isOpenProducerReport = (f: ReportLike | null | undefined): boolean =>
  !!f && f.metadata?.reported_by === "producer" && isBlockingFailure(f)

/** PURE: money that has been approved is decided; a later report never holds it. */
export const isDecidedPayout = (status: string | null | undefined): boolean =>
  status === "Approved" || status === "Paid"

/** Pieces in open producer reports, per run. Runs with none are absent. */
export async function openProducerReports(
  container: MedusaContainer | any,
  runIds: Array<string | null | undefined>
): Promise<Map<string, number>> {
  const ids = [...new Set(runIds.filter(Boolean).map(String))]
  const out = new Map<string, number>()
  if (!ids.length) return out
  const failures: any[] = await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listRunQualityFailures(
    { production_run_id: ids, status: ["open", "rework"] },
    { select: ["id", "production_run_id", "quantity", "status", "fault", "metadata"], take: 1000 }
  )
  for (const f of failures.filter(isOpenProducerReport)) {
    const id = String(f.production_run_id)
    out.set(id, (out.get(id) ?? 0) + (Number(f.quantity) || 0))
  }
  return out
}

/** Why this payout waits, in one line for staff, or null. */
export async function failureReportHoldFor(
  container: MedusaContainer | any,
  submission: { status?: string | null; items?: any[] | null } | null | undefined
): Promise<string | null> {
  if (!submission || isDecidedPayout(submission.status) || submission.status === "Rejected") return null
  const runIds = (submission.items ?? []).flatMap((i) =>
    Array.isArray(i?.production_run_ids) ? i.production_run_ids : []
  )
  const open = [...(await openProducerReports(container, runIds))]
  if (!open.length) return null
  const named = open.map(([id, pieces]) => `run ${id}, ${pieces} piece(s)`).join("; ")
  return `The maker's pay waits (${named}): ${FAILURE_REPORT_HOLD_MESSAGE}.`
}
