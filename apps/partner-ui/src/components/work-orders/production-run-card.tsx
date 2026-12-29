import {
  Alert,
  Badge,
  Container,
  Heading,
  StatusBadge,
  Text,
  clx,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"
import { PartnerDesign } from "../../hooks/api/partner-designs"
import { useAcceptPartnerProductionRun, useCompletePartnerProductionRun, useFinishPartnerProductionRun, useStartPartnerProductionRun } from "../../hooks/api/partner-production-runs"
import { useMe } from "../../hooks/api/users"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { getReassignmentNotice } from "../../lib/reassignment-notice"
import { formatPlannedOutput } from "../../lib/planned-sizes"
import { GoodsTransferSection } from "./goods-transfer-section"
import { RunStagePanel } from "./run-stage-panel"
import { DeclineRunDrawer } from "./decline-run-drawer"
import { EstimateJobPhotos } from "./estimate-job-swap"
import { RunNextAction } from "./run-next-action"
import { EstimateJobPieces } from "./estimate-job-pieces"
import { EstimateJobTracking } from "./estimate-job-tracking"
import { RunQualitySection } from "./run-quality-section"
import type { RunActionKey } from "../../lib/run-phase"
import { isProducerJob } from "../../lib/run-pay"
import { ownPendingTasks } from "../../lib/task-row"
import { useRunStage } from "../../hooks/api/partner-run-stages"
import { useRunQuality } from "../../hooks/api/partner-run-quality"
import { openReworkTaskId } from "../../lib/run-quality"
import { durationBetween, getTargetDateStatus, runCostCurrency, runStatusColor } from "../../lib/run-formatting"
import { money } from "../../lib/payment-submission-money"
import { WorkMessages } from "../work-messages"
import { ProgressStepper } from "./run-progress-stepper"
import { TimelineItem } from "./run-timeline-item"
import { InfoBanner } from "./run-info-banner"
import { FinishRunForm } from "./finish-run-form"
import { CompleteRunForm } from "./complete-run-form"
import { TaskRow } from "./task-row"
import { useOfferPaymentRequest } from "./use-offer-payment-request"
import { RunProfitShareButton } from "./run-profit-share"

/**
 * The work surface for a single production run: status, progress stepper,
 * contextual guidance, timeline, tasks/subtasks, and the
 * Accept/Start/Finish/Complete lifecycle actions.
 *
 * Shared (#342): rendered N-up by `DesignProductionSection` on `/designs/:id`,
 * and 1-up by the unified order detail (`/orders/:id`) for design work-orders.
 * `onActionSuccess` lets the order detail refetch the unified order so its
 * work-status badge follows a lifecycle transition.
 */
export const ProductionRunCard = ({
  run,
  design,
  consumptionLogs = [],
  consumptionCount = 0,
  onActionSuccess,
  showTimeline = true,
  taskLinkBase,
}: {
  run: any
  design: PartnerDesign
  consumptionLogs?: any[]
  consumptionCount?: number
  onActionSuccess?: () => void
  /** When false, the lifecycle timeline is omitted (the order detail renders it
   * in the sidebar Activity section instead). Defaults to true (design page). */
  showTimeline?: boolean
  /** When set (#342, order context), each task title links to the run-task
   * drawer at `${taskLinkBase}/${task.id}` (relative to the order detail, i.e.
   * `/orders/:id/tasks/:task_id`). Omitted on the design page — no drawer there. */
  taskLinkBase?: string
}) => {
  const runId = String(run.id)
  const status = String(run.status || "")
  const tasks = run.tasks || []
  const isSample = run.run_type === "sample"
  // #2500 — the sizes this run is planned in, shown before completion.
  const plannedSizes = formatPlannedOutput(run.planned_output)
  const prompt = usePrompt()
  const { t } = useTranslation()

  // #1228 — how this run got here. Needs the viewer's own partner id to tell
  // "re-assigned to you from someone else" apart from a run handed back to you.
  const { user } = useMe()
  const reassignmentNotice = getReassignmentNotice(run, user?.partner_id)

  const [showFinishForm, setShowFinishForm] = useState(false)
  const [showCompleteForm, setShowCompleteForm] = useState(false)
  const [finishNotes, setFinishNotes] = useState("")
  const [declining, setDeclining] = useState(false)
  const navigate = useNavigate()

  const accept = useAcceptPartnerProductionRun(runId, {
    onSuccess: () => {
      toast.success("Run accepted")
      onActionSuccess?.()
    },
  })
  const start = useStartPartnerProductionRun(runId, {
    onSuccess: () => {
      toast.success("Run started")
      onActionSuccess?.()
    },
  })
  const finish = useFinishPartnerProductionRun(runId, {
    onSuccess: () => {
      toast.success("Run finished — admin will review")
      onActionSuccess?.()
    },
  })
  // #2357 — after completing, offer the money step (opens the auto-draft).
  const offerPayment = useOfferPaymentRequest()
  const complete = useCompletePartnerProductionRun(runId, {
    onSuccess: () => {
      toast.success("Run completed")
      setShowCompleteForm(false)
      onActionSuccess?.()
      void offerPayment([runId])
    },
  })

  const isCancelled = status === "cancelled"
  const isCompleted = status === "completed"
  // Defence-in-depth: if the partner's assignment for this design is
  // cancelled, no run actions are permitted even if a non-cancelled run
  // lingers (cancelling the assignment now also cancels the run, but this
  // guards runs that predate that fix). The run's own status still gates
  // the individual transitions below.
  const assignmentCancelled = design?.partner_info?.partner_status === "cancelled"
  // #2767 — a producer's run of an accepted maker estimate only mirrors the
  // maker's run: the maker starts, finishes and completes; this one follows.
  const estimateJob = (run as any)?.estimate_job ?? null
  // The same read the Quality section uses; one request, shared by its key.
  const { data: quality } = useRunQuality(isCompleted && !estimateJob ? runId : "")
  const actionable = !isCancelled && !assignmentCancelled && !estimateJob
  // A maker's job from a producer's accepted estimate, seen by its maker.
  const fromProducer = isProducerJob(run) && !estimateJob
  const { stage } = useRunStage(runId, fromProducer)
  const goesToNextMaker = !!stage?.next_stages.length
  const canAccept = actionable && status === "sent_to_partner"
  const canStart = actionable && status === "in_progress" && !run.started_at
  const canFinish = actionable && status === "in_progress" && !!run.started_at && !run.finished_at
  const canComplete = actionable && status === "in_progress" && !!run.finished_at

  const completedTasks = tasks.filter((x: any) => String(x.status) === "completed").length
  const totalTasks = tasks.length
  const pendingTasks = ownPendingTasks(tasks as any[])

  const targetDateInfo = getTargetDateStatus((design as any)?.target_completion_date)

  // ── Actions ──

  const handleAccept = async () => {
    const confirmed = await prompt({
      title: "Accept Production Run",
      description: `Accept this ${isSample ? "sample" : "production"} run for "${design.name || "this design"}"? You'll be responsible for completing it.`,
      confirmText: "Accept",
      cancelText: "Cancel",
      variant: "confirmation",
    })
    if (!confirmed) return
    try {
      await accept.mutateAsync()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  const handleStart = async () => {
    try {
      await start.mutateAsync()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  const handleFinishClick = () => setShowFinishForm(true)

  const handleFinishConfirm = async () => {
    try {
      await finish.mutateAsync({ notes: finishNotes || undefined } as any)
      setShowFinishForm(false)
      setFinishNotes("")
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  const handleCompleteClick = () => setShowCompleteForm(true)

  /**
   * #2018 — `RunNextAction` decides WHICH action to offer (one derivation, unit
   * tested); the card still owns how to run it. This map is the whole seam.
   *
   * The old code derived the button here from `can*` and the guidance banner
   * separately from a stage-guidance helper — the same state, twice.
   */
  const runAction = (key: RunActionKey) => {
    if (key === "accept") return handleAccept()
    if (key === "start") return handleStart()
    if (key === "finish") return handleFinishClick()
    return handleCompleteClick()
  }
  const actionPending =
    accept.isPending || start.isPending || finish.isPending || complete.isPending

  // ── Timeline entries ──

  const timelineEntries: Array<{
    label: string
    dateStr: string
    duration?: string
    dotColor?: string
  }> = []

  if (run.accepted_at) {
    timelineEntries.push({
      label: "Accepted",
      dateStr: run.accepted_at,
      dotColor: "bg-ui-tag-blue-icon",
    })
  }
  if (run.started_at) {
    timelineEntries.push({
      label: "Started",
      dateStr: run.started_at,
      duration: run.accepted_at ? `${durationBetween(run.accepted_at, run.started_at)} after accept` : undefined,
      dotColor: "bg-ui-tag-orange-icon",
    })
  }
  if (run.finished_at) {
    timelineEntries.push({
      label: "Finished",
      dateStr: run.finished_at,
      duration: run.started_at ? `${durationBetween(run.started_at, run.finished_at)} work time` : undefined,
      dotColor: "bg-ui-tag-orange-icon",
    })
  }
  if (run.completed_at) {
    timelineEntries.push({
      label: "Completed",
      dateStr: run.completed_at,
      duration: run.finished_at ? `${durationBetween(run.finished_at, run.completed_at)} review` : undefined,
      dotColor: "bg-ui-tag-green-icon",
    })
  }

  return (
    <Container className={clx("divide-y p-0", { "opacity-60": isCancelled })}>
      {/* Header */}
      <div className="flex flex-col gap-y-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Heading level="h2">Production</Heading>
            <Badge size="2xsmall" color={isSample ? "blue" : "grey"}>
              {isSample ? "Sample" : "Production"}
            </Badge>
            <StatusBadge color={runStatusColor(status)}>
              {status.replace(/_/g, " ")}
            </StatusBadge>
            {targetDateInfo && (
              <Badge size="2xsmall" color={targetDateInfo.color}>
                {targetDateInfo.label}
              </Badge>
            )}
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle mt-1">
            Qty: {run.quantity ?? "-"}
            {plannedSizes ? ` · Sizes: ${plannedSizes}` : ""}
            {run.role ? ` · ${run.role}` : ""}
            {totalTasks > 0 ? ` · ${completedTasks}/${totalTasks} tasks` : ""}
            {consumptionCount > 0 ? ` · ${consumptionCount} material${consumptionCount !== 1 ? "s" : ""} logged` : ""}
          </Text>

          {/* Cancelled state with reason */}
          {isCancelled && (
            <div className="mt-2">
              <Text size="xsmall" className="text-ui-fg-error">
                This production run has been cancelled.
              </Text>
              {run.cancelled_reason && (
                <Text size="xsmall" className="text-ui-fg-subtle mt-0.5">
                  Reason: {run.cancelled_reason}
                </Text>
              )}
            </div>
          )}
        </div>

        {/* #2401 — renders nothing unless the run has a profit-share deal. */}
        <RunProfitShareButton
          runId={runId}
          profitSharePercent={run.profit_share_percent}
        />
      </div>

      {/* #2018 — the action first. Above the reassignment notice, the stepper
          and every section: this is what the partner came here to do. */}
      {estimateJob ? (
        <EstimateJobTracking job={estimateJob} producerRunId={runId} designId={run.design_id ?? design?.id} />
      ) : (
        <RunNextAction
          run={run}
          isSample={isSample}
          actionable={actionable}
          isPending={actionPending}
          reworkOpen={!!quality && !!openReworkTaskId(quality)}
          onAction={runAction}
          onDecline={() => setDeclining(true)}
        />
      )}
      {declining && canAccept ? (
        <DeclineRunDrawer
          runId={runId}
          fromProducer={fromProducer}
          onClose={() => setDeclining(false)}
          onDeclined={() => navigate("/orders/design", { replace: true })}
        />
      ) : null}

      {/* #1228 — how this run reached the partner. Sits ABOVE the stepper: a
          re-sent run and a fresh one are otherwise identical on screen, and
          "you're on your last chance to accept this" has to be read before the
          Accept button, not after it. */}
      {reassignmentNotice && (
        <InfoBanner
          title={reassignmentNotice.title}
          description={reassignmentNotice.description}
          variant={reassignmentNotice.variant}
        />
      )}

      {/* Progress stepper */}
      {/* #2767 — on a producer's estimate job the bar follows the MAKER's run:
          the parent sits at in_progress from the maker's accept, which the
          stepper would show as "Started" before the maker starts. */}
      <ProgressStepper
        run={
          estimateJob
            ? {
                ...estimateJob.maker_run,
                status: estimateJob.maker_run.started_at
                  ? estimateJob.maker_run.status
                  : estimateJob.maker_run.status === "in_progress"
                    ? "accepted"
                    : estimateJob.maker_run.status,
              }
            : run
        }
      />

      {/* Sample run emphasis — shown from accept onwards (not just after start) */}
      {isSample && !isCancelled && !isCompleted && run.accepted_at && (
        <InfoBanner
          title="Sample run — material tracking is essential"
          description="Log all materials used so the design cost can be estimated accurately."
          variant="warning"
        />
      )}

      {/* Inline tips — stage-specific workflow help */}
      {(canAccept || canStart || canComplete || (canFinish && consumptionCount === 0)) && (
        <div className="px-6 py-2">
          {canAccept && (
            <Alert variant="info" dismissible>
              {/* #2018 — this used to say "review the design specifications…"
                  full stop, which stopped being true the moment those sections
                  moved behind Details. It now says WHERE they are. */}
              Open <strong>Details</strong> to review the design specifications,
              inventory items and task list before accepting. Once accepted, you
              are committing to deliver {run.quantity} piece{run.quantity !== 1 ? "s" : ""}.
            </Alert>
          )}
          {canStart && (
            <Alert variant="info" dismissible>
              Before starting, ensure you have the required materials in stock.
              {isSample ? " Log materials as you go — this data sets the price for future orders." : ""}
            </Alert>
          )}
          {canFinish && consumptionCount === 0 && (
            <Alert variant="warning" dismissible>
              No materials have been logged yet. Use the Material Usage section below to record what you've consumed before marking as finished.
            </Alert>
          )}
          {canComplete && (
            <Alert variant="info" dismissible>
              Complete the run by entering your output count, production cost, and any final material logs.
              {isSample ? " Accurate data here directly impacts the design's pricing." : ""}
            </Alert>
          )}
        </div>
      )}

      {/* Finish confirmation — Medusa side drawer */}
      {canFinish && (
        <FinishRunForm
          open={showFinishForm}
          onOpenChange={(o) => { setShowFinishForm(o); if (!o) setFinishNotes("") }}
          pendingTasks={pendingTasks}
          finishNotes={finishNotes}
          setFinishNotes={setFinishNotes}
          onConfirm={handleFinishConfirm}
          isLoading={finish.isPending}
          isSample={isSample}
          consumptionCount={consumptionCount}
        />
      )}

      {/* Complete confirmation — Medusa focus modal (multi-step input) */}
      {canComplete && (
        <CompleteRunForm
          run={run}
          design={design}
          onComplete={async (body) => {
            try {
              const result = await complete.mutateAsync(body as any)
              // Check for partial consumption failures
              const submitted = body?.consumptions?.length || 0
              const logged = (result as any)?.consumptions_logged || 0
              if (submitted > 0 && logged < submitted) {
                toast.warning(
                  `${logged} of ${submitted} consumption entries were recorded. ${submitted - logged} failed — check inventory items.`
                )
              }
              setShowCompleteForm(false)
            } catch (e) {
              toast.error(extractErrorMessage(e))
            }
          }}
          open={showCompleteForm}
          onOpenChange={setShowCompleteForm}
          isLoading={complete.isPending}
          isSample={isSample}
          existingConsumptionCount={consumptionCount}
        />
      )}

      {/* #2935 — a stage of a producer's job: pieces coming in from the earlier
          maker, sent on to the next, and material lent by the producer. The
          maker's own run, or (on the producer's run) the maker's run it follows. */}
      {(fromProducer || estimateJob?.maker_run?.id) && (
        <RunStagePanel runId={estimateJob?.maker_run?.id ?? runId} className="px-6 py-4" />
      )}

      {(fromProducer || estimateJob?.maker_run?.id) && (
        <WorkMessages
          about={{ about_type: "production_run", about_id: estimateJob?.maker_run?.id ?? runId }}
          className="px-6 py-4"
        />
      )}

      {fromProducer && run.started_at && !isCompleted && !isCancelled ? (
        <div className="flex items-center justify-between gap-x-4 px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.workOrders.runPhotos.makerHint")}
          </Text>
          <EstimateJobPhotos makerRunId={runId} />
        </div>
      ) : null}

      {/* Pieces that did not pass: the producer checks and sends back, the maker
          sees what to redo and the pay that waits. The maker's run, for both. */}
      {(isCompleted || estimateJob?.maker_run?.id) && (
        <RunQualitySection runId={estimateJob?.maker_run?.id ?? runId} />
      )}

      {/* The producer's side of the finished pieces: where they go, and counting them in. */}
      {estimateJob?.maker_run?.id && (
        <EstimateJobPieces
          makerRunId={estimateJob.maker_run.id}
          cancelled={estimateJob.maker_run.status === "cancelled"}
        />
      )}

      {/* Where the output goes next (#891). Completed runs only — before that
          there is nothing produced to move. Not on a producer's own card: the
          pieces are in the maker's run, shown above. Nor when the next maker
          takes them: they are sent from the stage panel above. */}
      {!estimateJob && !goesToNextMaker && <GoodsTransferSection runId={runId} isCompleted={isCompleted} />}

      {/* Yield summary (shown after completion) */}
      {isCompleted && run.produced_quantity != null && (
        <div className="px-6 py-4">
          <Text size="xsmall" weight="plus" className="text-ui-fg-subtle mb-2">
            Output
          </Text>
          <div className="flex items-center gap-4">
            <div>
              <Text size="xsmall" className="text-ui-fg-muted">Ordered</Text>
              <Text size="small" weight="plus">{run.quantity}</Text>
            </div>
            <div>
              <Text size="xsmall" className="text-ui-fg-muted">Good</Text>
              <Text size="small" weight="plus">{run.produced_quantity}</Text>
            </div>
            {(run.rejected_quantity || 0) > 0 && (
              <div>
                <Text size="xsmall" className="text-ui-fg-muted">Failed</Text>
                <Text size="small" weight="plus" className="text-ui-fg-error">{run.rejected_quantity}</Text>
              </div>
            )}
            <div>
              <Text size="xsmall" className="text-ui-fg-muted">Yield</Text>
              <Text size="small" weight="plus">
                {run.quantity > 0 ? Math.round((run.produced_quantity / run.quantity) * 100) : 0}%
              </Text>
            </div>
          </div>
          {run.rejection_reason && (
            <Text size="xsmall" className="text-ui-fg-subtle mt-2">
              Why they failed: {run.rejection_reason.replace(/_/g, " ")}
              {run.rejection_notes ? `. ${run.rejection_notes}` : ""}
            </Text>
          )}
        </div>
      )}

      {/* Submitted details (cost, notes) */}
      {/* Boolean, not the last truthy operand — a cost of 0 with no notes
          would otherwise render a bare 0 where the section should be. */}
      {Boolean(
        run.finish_notes || run.completion_notes || (run.partner_cost_estimate != null && !canAccept)
      ) && (
        <div className="px-6 py-4">
          <Text size="xsmall" weight="plus" className="text-ui-fg-subtle mb-2">
            Your submitted details
          </Text>
          <div className="flex flex-col gap-y-1.5">
            {run.partner_cost_estimate != null && !canAccept && (
              <div className="flex items-center gap-2">
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Cost ({run.cost_type === "per_unit" ? "per unit" : "total"}):
                </Text>
                <Text size="xsmall" weight="plus">
                  {money(run.partner_cost_estimate, runCostCurrency(run, design as any))}
                  {/* #3095 — what you are paid: the pieces made, never more
                      than were ordered (the same figure as your payout). */}
                  {run.cost_type === "per_unit" && run.produced_quantity
                    ? (() => {
                        const ordered = Number(run.quantity) || 0
                        const billed = ordered > 0 ? Math.min(run.produced_quantity, ordered) : run.produced_quantity
                        return ` × ${billed} = ${money(Math.round(run.partner_cost_estimate * billed * 100) / 100, runCostCurrency(run, design as any))}`
                      })()
                    : ""
                  }
                </Text>
              </div>
            )}
            {run.finish_notes && (
              <div>
                <Text size="xsmall" className="text-ui-fg-subtle">Finish notes:</Text>
                <Text size="xsmall" className="mt-0.5">{run.finish_notes}</Text>
              </div>
            )}
            {run.completion_notes && (
              <div>
                <Text size="xsmall" className="text-ui-fg-subtle">Completion notes:</Text>
                <Text size="xsmall" className="mt-0.5">{run.completion_notes}</Text>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Material summary for completed runs */}
      {isCompleted && consumptionLogs.length > 0 && (
        <div className="px-6 py-4">
          <Text size="xsmall" weight="plus" className="text-ui-fg-subtle mb-2">
            Materials used ({consumptionLogs.length})
          </Text>
          <div className="flex flex-col gap-y-1">
            {consumptionLogs.slice(0, 5).map((log: any) => {
              const item = ((design?.inventory_items || []) as any[]).find(
                (i: any) => i.id === log.inventory_item_id
              )
              const label = item?.title || item?.sku || log.inventory_item_id
              return (
                <div key={log.id} className="flex items-center justify-between">
                  <Text size="xsmall" className="text-ui-fg-subtle">{label}</Text>
                  <Text size="xsmall">
                    {log.quantity} {log.unit_of_measure}
                    {log.unit_cost ? ` @ ${log.unit_cost}/unit` : ""}
                  </Text>
                </div>
              )
            })}
            {consumptionLogs.length > 5 && (
              <Text size="xsmall" className="text-ui-fg-muted mt-1">
                +{consumptionLogs.length - 5} more in Material Usage below
              </Text>
            )}
          </div>
        </div>
      )}

      {/* Timeline (dot + line pattern) */}
      {showTimeline && timelineEntries.length > 0 && (
        <div className="px-6 py-4">
          <Text size="xsmall" weight="plus" className="text-ui-fg-subtle mb-3">
            Timeline
          </Text>
          <div className="flex flex-col">
            {timelineEntries.map((entry, idx) => (
              <TimelineItem
                key={entry.label}
                label={entry.label}
                dateStr={entry.dateStr}
                duration={entry.duration}
                isLast={idx === timelineEntries.length - 1}
                dotColor={entry.dotColor}
              />
            ))}
          </div>
        </div>
      )}

      {/* Tasks — compact rows; the detail lives in the task drawer (#2019). */}
      {totalTasks > 0 && (
        <div className="px-6 py-4">
          <Text size="xsmall" weight="plus" className="text-ui-fg-subtle mb-1">
            Tasks ({completedTasks}/{totalTasks})
          </Text>
          <div className="divide-y divide-ui-border-base">
            {tasks.map((x: any) => (
              <TaskRow key={String(x.id)} task={x} linkBase={taskLinkBase} />
            ))}
          </div>
        </div>
      )}
    </Container>
  )
}
