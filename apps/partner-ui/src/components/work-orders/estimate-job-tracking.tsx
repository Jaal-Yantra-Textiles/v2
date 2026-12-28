import { Heading, StatusBadge, Text } from "@medusajs/ui"
import type { ReactNode } from "react"
import { Link } from "react-router-dom"

import { money } from "../../lib/payment-submission-money"
import { runStatusColor } from "../../lib/run-formatting"
import { EstimateJobPhotos, EstimateJobSwap, type ProducerJobSwap } from "./estimate-job-swap"
import { EstimateJobTransitLosses } from "./estimate-job-transit-losses"

/**
 * #2767 — what a PRODUCER sees on their run of an accepted maker estimate, in
 * place of Start / Finish / Complete. The maker makes it; this run follows the
 * maker's (the backend refuses those actions on it). Shape: `estimate_job`
 * from GET /partners/production-runs/:id.
 */
export type ProducerEstimateJob = {
  state: string | null
  maker: { id: string | null; name: string | null }
  maker_run: {
    id: string
    status: string
    accepted_at: string | null
    started_at: string | null
    finished_at: string | null
    completed_at: string | null
    updated_at?: string | null
  }
  /** Swapping a stalled maker (founder 2026-12-28). Absent on older servers. */
  swap?: ProducerJobSwap
  amount: number
  currency_code: string | null
  quality_check_task_id: string | null
  reworks_used: number
  reworks_allowed: number | null
  bill: {
    id: string
    total: number
    paid: number
    /** Steps JYT waived: on the bill, no money asked. */
    waived?: number
    due_now: { kind: string; amount: number } | null
    balance_on_hold: boolean
    refund_due: number
    pay_url: string | null
  } | null
}

const makerStep = (r: ProducerEstimateJob["maker_run"]) => {
  if (r.status === "cancelled") return "Cancelled"
  if (r.status === "awaiting_reassignment") return "Turned down, pick another maker"
  if (r.completed_at || r.status === "completed") return "Completed"
  if (r.finished_at) return "Finished, waiting for your check"
  if (r.started_at) return "Making it"
  if (r.accepted_at) return "Accepted, not started yet"
  return "Sent to the maker, waiting for them to accept"
}

const Row = ({ label, value }: { label: string; value: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-x-4">
    <Text size="small" className="text-ui-fg-subtle">
      {label}
    </Text>
    <Text size="small" weight="plus" className="text-right">
      {value}
    </Text>
  </div>
)

export const EstimateJobTracking = ({
  job,
  producerRunId,
}: {
  job: ProducerEstimateJob
  /** The producer's own run (this page). Needed to swap the maker. */
  producerRunId?: string
}) => {
  const cur = job.currency_code
  const bill = job.bill
  const step = makerStep(job.maker_run)

  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-4 px-6 py-4">
      <div>
        <Heading level="h3">
          {job.maker.name ? `${job.maker.name} is making this` : "A maker is making this"}
        </Heading>
        <Text size="small" className="text-ui-fg-subtle mt-1">
          You follow the job here. It moves on its own as the maker accepts,
          starts and finishes, so there is nothing to start or complete on your
          side.
        </Text>
      </div>

      <div className="flex flex-col gap-y-2">
        <Row
          label="Maker's step"
          value={
            <StatusBadge color={runStatusColor(job.maker_run.status)}>{step}</StatusBadge>
          }
        />
        <Row label="Agreed price" value={money(job.amount, cur)} />
        {bill ? (
          <>
            <Row label="Paid so far" value={money(bill.paid, cur)} />
            {(bill.waived ?? 0) > 0 ? <Row label="Waived by JYT" value={money(bill.waived ?? 0, cur)} /> : null}
            {bill.due_now ? (
              <Row
                label={bill.balance_on_hold ? "Balance, after your check" : "Due now"}
                value={money(bill.due_now.amount, cur)}
              />
            ) : null}
            {bill.refund_due > 0 ? (
              <Row label="Owed back to you" value={money(bill.refund_due, cur)} />
            ) : null}
          </>
        ) : null}
      </div>

      {job.state === "rework" ? (
        <Text size="small" className="text-ui-fg-subtle">
          The maker is redoing the pieces ({job.reworks_used}
          {job.reworks_allowed ? ` of ${job.reworks_allowed}` : ""}). You'll get a
          new check when they finish.
        </Text>
      ) : job.quality_check_task_id && job.state === "awaiting_check" ? (
        <Link
          to={`/tasks/${job.quality_check_task_id}`}
          className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover w-fit"
        >
          Check the maker's work
        </Link>
      ) : null}

      {job.swap && producerRunId ? (
        <EstimateJobSwap
          producerRunId={producerRunId}
          makerRunId={job.maker_run.id}
          makerName={job.maker.name}
          currency={cur}
          swap={job.swap}
        />
      ) : null}

      {producerRunId ? <EstimateJobTransitLosses producerRunId={producerRunId} /> : null}

      {job.maker_run.status !== "completed" && job.maker_run.status !== "cancelled" ? (
        <EstimateJobPhotos makerRunId={job.maker_run.id} />
      ) : null}

      {bill?.pay_url && bill.due_now && !bill.balance_on_hold ? (
        <a
          href={bill.pay_url}
          target="_blank"
          rel="noreferrer"
          className="txt-compact-small-plus text-ui-fg-interactive hover:text-ui-fg-interactive-hover w-fit"
        >
          Pay {money(bill.due_now.amount, cur)}
        </a>
      ) : null}
    </div>
  )
}
