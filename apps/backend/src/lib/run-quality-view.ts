import { currencyOfRun } from "./work-orders/own-currency"
import { readEstimateJob } from "../api/admin/estimate-jobs/lib/read-estimate-jobs"
import { isInspectionReport } from "../modules/inventory_orders/lib/inspection-fee"
import { PAYMENT_SUBMISSIONS_MODULE } from "../modules/payment_submissions"
import { FAILURE_REPORT_HOLD } from "../workflows/payment_submissions/lib/failure-report-hold"
import { heldPayoutBlock } from "../workflows/payment_submissions/lib/run-retention"
import { listRunQualityFailures } from "../workflows/production-runs/lib/run-quality-failures"
import { readFailureReport } from "./producer-failure-report"
import { retrieveRunForMakerOrProducer } from "./producer-run-access"
import { isSampleJob } from "./sample-fault-ask"

/**
 * What a run's maker, or the producer who hired them, is shown about its
 * quality: the failed pieces, the producer's checks, and (maker only) the pay
 * that waits because of it. READ ONLY — nothing here decides or moves money.
 */

export type RunPayHold = {
  reason: "awaiting_quality_check" | "bill_not_paid" | "job_cancelled" | "failure_report_open" | "quality_failure_open" | "held_until_not_reached"
  amount: number
  currency_code: string
  held_until: string | null
}

/** PURE: a check as either side may see it — never who at JYT decided, nor the stock moves behind it. */
export const viewJobCheck = (c: any, fabrics: { inventory_item_id: string; name: string }[] | null = null) => ({
  id: c.id as string,
  result: c.result as "passed" | "failed",
  outcome: (c.outcome ?? null) as "rework" | "money_back" | "partial_credit" | "asked_maker" | null,
  fault_answer: (c.fault_answer ?? null) as "agreed" | "disagreed" | "no_answer" | null,
  fault_answer_note: (c.fault_answer_note ?? null) as string | null,
  fault_decision: (c.fault_decision ?? null) as "maker" | "not_maker" | null,
  fault_decision_reason: (c.fault_decision_reason ?? null) as string | null,
  /** A sample made in several fabrics: the names of those that were not right, and what the producer wants for them. */
  failed_fabrics: (fabrics ?? []).filter((f) => (c.failed_fabrics ?? []).includes(f.inventory_item_id)).map((f) => f.name),
  failed_remedy: (c.failed_remedy ?? null) as "redo" | "credit" | null,
  notes: (c.notes ?? null) as string | null,
  photos: (Array.isArray(c.photos) ? c.photos : []) as string[],
  by: (c.decided_by_type === "admin" ? "jyt" : "producer") as "jyt" | "producer",
  created_at: c.created_at,
})

/** PURE: who found it. */
const reportedBy = (f: any): "jyt" | "producer" | "maker" =>
  f.recorded_by_type === "admin" ? "jyt" : f.metadata?.reported_by === "producer" ? "producer" : "maker"

/** PURE: a failure as the MAKER sees it: their own money, never the id of whoever recorded it. */
export const viewFailureForMaker = ({ metadata: _metadata, recorded_by: _by, ...f }: any) => ({
  ...f,
  reported_by: reportedBy({ ...f, metadata: _metadata }),
})

/** PURE: a failure as the PRODUCER may see it: the pieces, never the maker's rate, pay or credits. */
export const viewFailureForProducer = (f: any) => ({
  id: f.id as string,
  production_run_id: f.production_run_id as string,
  quantity: Number(f.quantity),
  fault: f.fault as string,
  reason: f.reason as string,
  notes: (f.notes ?? null) as string | null,
  photos: (Array.isArray(f.photos) ? f.photos : []) as unknown[],
  status: f.status as string,
  rework_tries: Number(f.rework_tries ?? 0),
  recorded_by_type: f.recorded_by_type as string,
  reported_by: reportedBy(f),
  created_at: f.created_at,
  resolved_at: f.resolved_at ?? null,
})

/** A paid or refused payout holds nothing any more. */
const SETTLED_PAYOUT = new Set(["Approved", "Paid", "Rejected"])

/** The held (retention) part of a JYT run's payout, while it still waits. */
async function heldRetention(container: any, runId: string, failures: any[]): Promise<RunPayHold | null> {
  const payouts: any[] = await (container.resolve(PAYMENT_SUBMISSIONS_MODULE) as any).listPaymentSubmissions({
    held_for_run_id: runId,
  })
  const blocked = payouts
    .filter((p) => !SETTLED_PAYOUT.has(String(p.status)))
    .map((p) => ({ p, reason: heldPayoutBlock(p, failures) }))
    .filter((x) => x.reason) as Array<{ p: any; reason: RunPayHold["reason"] }>
  if (!blocked.length) return null
  const { p, reason } = blocked[0]
  return {
    reason,
    amount: Math.round(blocked.reduce((s, x) => s + (Number(x.p.total_amount) || 0), 0) * 100) / 100,
    currency_code: String(p.currency || "inr").toLowerCase(),
    held_until: p.held_until ? new Date(p.held_until).toISOString() : null,
  }
}

export async function readRunQuality(container: any, runId: string, partnerId: string) {
  const run: any = await retrieveRunForMakerOrProducer(container, runId, partnerId)
  const viewer: "maker" | "producer" = String(run.partner_id) === String(partnerId) ? "maker" : "producer"
  const failures = await listRunQualityFailures(container, run.id)

  const jobId = run.metadata?.purchase_bill_job_id
  const found: any = jobId ? await readEstimateJob(container, jobId) : null
  // After a maker swap the job belongs to the new maker's run: the old run
  // shows none of the new maker's checks or pay.
  const job = found?.maker_run?.id === run.id ? found : null

  let payHold: RunPayHold | null = null
  if (viewer === "maker" && job?.payout_hold) {
    payHold = {
      reason: job.payout_hold.reason,
      amount: job.maker_owed,
      currency_code: await currencyOfRun(container, run),
      held_until: null,
    }
  } else if (viewer === "maker" && !jobId) {
    payHold = await heldRetention(container, run.id, failures)
  }

  return {
    viewer,
    quality_failures: failures.map(viewer === "maker" ? viewFailureForMaker : viewFailureForProducer),
    count: failures.length,
    job: job
      ? {
          id: job.id as string,
          state: job.state as string,
          reworks_used: job.reworks_used as number,
          reworks_allowed: job.reworks_allowed as number,
          rework_task_id: viewer === "maker" ? ((job.rework_task_id ?? null) as string | null) : null,
          /** A sample made in several fabrics: each one and how it stands. The maker never sees the stock item. */
          fabrics: (job.fabrics ?? []).map(({ inventory_item_id, ...f }) => (viewer === "producer" ? { ...f, inventory_item_id } : f)),
          /** Failing a sample asks its maker first, it is not a rework at once. */
          is_sample: await isSampleJob(container, { design_inquiry_id: run.metadata?.design_inquiry_id }),
          /** Until when the maker can answer about a failed sample; null once JYT decides. */
          fault_answer_by: job.fault?.answer_by ? new Date(job.fault.answer_by).toISOString() : null,
          // JYT's report is what the producer paid for: they get it whole, beside the checks. The maker does not.
          checks: job.checks.filter((c: any) => !isInspectionReport(c)).map((c: any) => viewJobCheck(c, job.fabrics)),
          inspection: viewer === "producer" ? job.inspection : null,
        }
      : null,
    pay_hold: payHold,
    /** Producer only: their open report is what the maker's pay waits for. Never an amount. */
    maker_pay_waits: viewer === "producer" && job?.payout_hold?.reason === FAILURE_REPORT_HOLD,
    /** Producer only: failed pieces found after passing the work (7 days). */
    report: viewer === "producer" && job ? await readFailureReport(container, run, failures) : null,
  }
}
