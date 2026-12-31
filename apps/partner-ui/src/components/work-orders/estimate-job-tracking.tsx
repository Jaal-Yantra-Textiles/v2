import { CheckCircleSolid, CircleDottedLine } from "@medusajs/icons"
import { Button, Heading, StatusBadge, Text } from "@medusajs/ui"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { orderAgainPath } from "../../lib/design-next-step"
import { money } from "../../lib/payment-submission-money"
import { runStatusColor } from "../../lib/run-formatting"
import { PhotoStrip } from "../common/photo-strip"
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
  /** What the maker works through, photos put on the job, and their finished count. Absent on older servers. */
  steps?: Array<{ id: string; title: string; done: boolean; done_by: "maker" | "jyt" }>
  photos?: Array<{ url: string; by: "maker" | "producer"; added_at: string | null }>
  pieces?: {
    ordered: number | null
    good: number
    failed: number
    failed_reason: string | null
    failed_notes: string | null
  } | null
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

/** Decides the heading: a finished job must not still read "is making this". */
export const trackingPhase = (
  r: Pick<ProducerEstimateJob["maker_run"], "status" | "completed_at" | "finished_at" | "started_at">
) => {
  if (r.status === "cancelled" || r.status === "awaiting_reassignment") return "stopped" as const
  if (r.completed_at || r.finished_at || r.status === "completed") return "made" as const
  return r.started_at ? ("making" as const) : ("waiting" as const)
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
  designId,
}: {
  job: ProducerEstimateJob
  /** The producer's own run (this page). Needed to swap the maker. */
  producerRunId?: string
  /** To order the same job again once it is finished and checked. */
  designId?: string | null
}) => {
  const { t } = useTranslation()
  const cur = job.currency_code
  const bill = job.bill
  const step = makerStep(job.maker_run)
  const phase = trackingPhase(job.maker_run)

  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-4 px-6 py-4">
      <div>
        <Heading level="h3">
          {t(`partner.workOrders.tracking.heading.${phase}`, {
            name: job.maker.name ?? t("partner.workOrders.tracking.aMaker"),
          })}
        </Heading>
        <Text size="small" className="text-ui-fg-subtle mt-1">
          {t(`partner.workOrders.tracking.text.${phase}`)}
        </Text>
      </div>

      <div className="flex flex-col gap-y-2">
        <Row
          label="Maker's step"
          value={<StatusBadge color={runStatusColor(job.maker_run.status)}>{step}</StatusBadge>}
        />
        {job.pieces ? (
          <Row
            label={t("partner.workOrders.tracking.made")}
            value={
              job.pieces.failed > 0
                ? t("partner.workOrders.tracking.goodFailed", { good: job.pieces.good, failed: job.pieces.failed })
                : t("partner.workOrders.tracking.good", { good: job.pieces.good })
            }
          />
        ) : null}
        {job.pieces?.failed && (job.pieces.failed_reason || job.pieces.failed_notes) ? (
          <Row
            label={t("partner.workOrders.tracking.whyFailed")}
            value={[job.pieces.failed_reason?.replace(/_/g, " "), job.pieces.failed_notes].filter(Boolean).join(". ")}
          />
        ) : null}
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
            {bill.refund_due > 0 ? <Row label="Owed back to you" value={money(bill.refund_due, cur)} /> : null}
          </>
        ) : null}
      </div>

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

      {job.steps?.length ? (
        <div className="flex flex-col gap-y-2">
          <Text size="small" leading="compact" weight="plus">
            {t("partner.workOrders.tracking.steps", {
              done: job.steps.filter((s) => s.done).length,
              total: job.steps.length,
            })}
          </Text>
          <ul className="flex flex-col gap-y-1.5">
            {job.steps.map((s) => (
              <li key={s.id} className="flex items-center gap-x-2">
                {s.done ? (
                  <CheckCircleSolid
                    className="text-ui-tag-green-icon shrink-0"
                    aria-label={t("partner.workOrders.tracking.done")}
                  />
                ) : (
                  <CircleDottedLine
                    className="text-ui-fg-muted shrink-0"
                    aria-label={t("partner.workOrders.tracking.notDone")}
                  />
                )}
                <Text size="small" className={s.done ? "text-ui-fg-subtle" : undefined}>
                  {s.title}
                  {s.done_by === "jyt" ? ` · ${t("partner.workOrders.tracking.byJyt")}` : ""}
                </Text>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {job.photos?.length ? (
        <div className="flex flex-col gap-y-2">
          <Text size="small" leading="compact" weight="plus">
            {t("partner.workOrders.tracking.photos")}
          </Text>
          <PhotoStrip
            photos={job.photos.map((p) => ({ url: p.url, alt: t(`partner.workOrders.tracking.photoBy.${p.by}`) }))}
          />
        </div>
      ) : null}

      {job.maker_run.status !== "completed" && job.maker_run.status !== "cancelled" ? (
        <EstimateJobPhotos makerRunId={job.maker_run.id} />
      ) : null}

      {job.state === "checked" && producerRunId && designId ? (
        <Button size="small" variant="secondary" className="w-fit" asChild>
          <Link to={orderAgainPath(designId, producerRunId)}>{t("partner.designs.nextStep.done.action")}</Link>
        </Button>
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
