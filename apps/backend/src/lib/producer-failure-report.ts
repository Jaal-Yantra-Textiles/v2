/**
 * A producer reports failed pieces AFTER passing a maker's work (founder,
 * 2026-12-29): for 7 days from the pass. After that the maker's pay is final.
 *
 * The report is an ordinary maker-fault `run_quality_failure`: the maker
 * reworks first, and only staff settle one that cannot be reworked. The
 * maker's payout waits until then (`failure-report-hold`). A payout
 * that is already approved or paid is never changed here; settling records
 * what is owed as a partner credit ("pay and deduct later").
 */
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../modules/inventory_orders"
import { PAYMENT_SUBMISSIONS_MODULE } from "../modules/payment_submissions"
import {
  failedPiecesOutstanding,
  listRunQualityFailures,
  madeQuantity,
  recordRunQualityFailure,
} from "../workflows/production-runs/lib/run-quality-failures"
import { retrieveRunForProducer } from "./producer-run-access"

export const FAILURE_REPORT_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

type JobLike = {
  production_run_id?: string | null
  quality_checked_at?: Date | string | null
  checks?: Array<{ result?: string; outcome?: string | null; fault_decision?: string | null }> | null
}

export type ReportBlock = "not_passed" | "settled_by_jyt" | "other_maker" | "window_closed"

/** PURE: until when a producer may report on this run, or why they may not. */
export function failureReportWindow(
  job: JobLike | null | undefined,
  runId: string,
  now: Date = new Date()
): { until: string | null; blocked: ReportBlock | null } {
  if (!job?.quality_checked_at) return { until: null, blocked: "not_passed" }
  // After a swap the check was on the new maker's pieces, not this run's.
  if (job.production_run_id && job.production_run_id !== runId) return { until: null, blocked: "other_maker" }
  // JYT closed the check with a partial credit: it failed and was settled then.
  // Or said a failed sample was not the maker's mistake.
  if ((job.checks ?? []).some((c) => c?.outcome === "partial_credit" || c?.fault_decision === "not_maker")) return { until: null, blocked: "settled_by_jyt" }
  const until = new Date(new Date(job.quality_checked_at).getTime() + FAILURE_REPORT_DAYS * DAY_MS)
  return { until: until.toISOString(), blocked: now.getTime() > until.getTime() ? "window_closed" : null }
}

/** PURE: pieces the producer passed: made, and never one that did not arrive. */
export function passedPieces(run: any): number {
  const made = madeQuantity(run)
  const arrived = run?.arrived_quantity
  if (arrived === null || arrived === undefined || arrived === "") return made
  const n = Number(arrived)
  return Number.isFinite(n) && n >= 0 ? Math.min(made, n) : made
}

const BLOCK_MESSAGE: Record<ReportBlock, string> = {
  not_passed: "Check the work first. Failed pieces are reported on the check until you pass it.",
  settled_by_jyt: "JYT already settled the check on this job.",
  other_maker: "This job moved to another maker, so this check was not on these pieces.",
  window_closed: `Failed pieces can be reported for ${FAILURE_REPORT_DAYS} days after you pass the work. The maker's pay is final now.`,
}

async function jobOfRun(container: any, run: any) {
  const jobId = run?.metadata?.purchase_bill_job_id
  if (!jobId) return null
  const [job] = await container
    .resolve(ORDER_INVENTORY_MODULE)
    .listPurchaseBillJobs({ id: jobId }, { relations: ["bill", "checks"], take: 1 })
  return job ?? null
}

/** What the producer's screen offers: still open, until when, and for how many pieces. */
export async function readFailureReport(container: any, run: any, failures: any[], now: Date = new Date()) {
  const job = await jobOfRun(container, run)
  const window = failureReportWindow(job, run.id, now)
  if (!window.until) return null
  const left = Math.max(0, passedPieces(run) - failedPiecesOutstanding(failures, { forStaff: true }))
  return { open: !window.blocked && left > 0, until: window.until, pieces_left: left }
}

export async function reportFailedPieces(
  container: any,
  input: {
    run_id: string
    producer_id: string
    quantity: number
    reason: string
    notes?: string | null
    photos?: string[] | null
  },
  now: Date = new Date()
) {
  const run = await retrieveRunForProducer(container, input.run_id, input.producer_id)
  const job = await jobOfRun(container, run)
  if (!job || job.bill?.buyer_partner_id !== input.producer_id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${input.run_id} not found`)
  }
  const { blocked } = failureReportWindow(job, run.id, now)
  if (blocked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, BLOCK_MESSAGE[blocked])

  const failure = await recordRunQualityFailure(container, {
    run_id: run.id,
    quantity: input.quantity,
    fault: "maker",
    reason: input.reason,
    notes: input.notes ?? null,
    photos: input.photos ?? null,
    actor: { type: "partner", id: input.producer_id },
    from_producer: { max_pieces: passedPieces(run) },
  })
  await tellStaff(container, failure, run)
  return failure
}

/** Staff decide what a failed rework costs, so they see each report and where the maker's pay stands. */
async function tellStaff(container: any, failure: any, run: any) {
  try {
    const items: any[] = await container
      .resolve(PAYMENT_SUBMISSIONS_MODULE)
      .listPaymentSubmissionItems({ design_id: [String(run.design_id)] }, { relations: ["submission"] })
    const statuses = items
      .filter((i) => (i?.production_run_ids ?? []).includes(run.id))
      .map((i) => String(i.submission?.status ?? ""))
    const paid = statuses.find((s) => s === "Paid") ?? statuses.find((s) => s === "Approved")
    await container.resolve(Modules.NOTIFICATION).createNotifications({
      to: "",
      channel: "feed",
      template: "admin-ui",
      idempotency_key: `run_quality_failure:${failure.id}:from_producer`,
      data: {
        title: `A producer reported ${failure.quantity} failed piece(s) after passing the work`,
        description:
          `Run ${run.id}: "${failure.reason}". The maker was asked to rework them. ` +
          (paid
            ? `The maker's payout is already ${paid.toLowerCase()} and was not changed: if the rework fails, settling it records what they owe.`
            : `The maker's pay for this job waits until the rework is done, or you settle or waive the report.`),
        metadata: {
          kind: "run_quality_failure_from_producer",
          production_run_id: run.id,
          run_quality_failure_id: failure.id,
          partner_id: run.partner_id,
          payout_status: paid ?? null,
          severity: "warning",
          action_required: true,
        },
      },
    })
  } catch {
    /* best-effort: the failure itself is recorded */
  }
}
