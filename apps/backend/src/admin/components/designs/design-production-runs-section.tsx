import { Container, Heading, Skeleton, Text, Badge, Button, toast } from "@medusajs/ui"
import { Plus } from "@medusajs/icons"
import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"

import { AdminDesign } from "../../hooks/api/designs"
import { ApproveDesignDialog } from "./approve-design-dialog"
import { useProductionRuns, useCancelProductionRun } from "../../hooks/api/production-runs"
import { RunOutputReviewPanel } from "../production-runs/run-output-review-panel"
import { runsAwaitingOutputReview } from "../../lib/run-review"
import { productionRunStatusColor as statusColor } from "../../lib/status-colors"

interface DesignProductionRunsSectionProps {
  design: AdminDesign
}

export const DesignProductionRunsSection = ({ design }: DesignProductionRunsSectionProps) => {
  const { production_runs, isLoading } = useProductionRuns({
    design_id: design.id,
    limit: 50,
    offset: 0,
  })

  const runs = production_runs || []

  // Build partner name map from design.partners for display
  const partnerNameMap: Record<string, string> = {}
  for (const p of ((design as any)?.partners || []) as any[]) {
    if (p?.id && p?.name) partnerNameMap[p.id] = p.name
  }

  const isInReview = design.status === "Technical_Review"

  /*
    #1898 — two DIFFERENT approvals were being conflated here.

    The button below is the DESIGN approve (POST /admin/designs/:id/approve):
    it sets the design's status and creates the product listing. Reviewing what
    a completed run PRODUCED is a separate axis — `run.approval_decision`,
    added by #1805 — and this page had no control for it at all.

    So a design already `Approved` showed no button (correct for the design
    approve, whose skip list in complete-production-run.ts deliberately leaves
    the status alone) while its completed runs sat undecided with nowhere to
    decide them. The global queue was no help either: it hid child runs.

    Gate this on the runs themselves, never on design.status.
  */
  const runsAwaitingReview = runsAwaitingOutputReview(runs as any[])
  const [reviewDecision, setReviewDecision] = useState<"approve" | "reject" | null>(null)
  /**
   * #2030 item 3 — a confirm became a QUESTION.
   *
   * The old prompt asked "approve?" and nothing else, so a design stating two
   * sizes minted a variant with no size and said nothing about it. The dialog
   * asks which size the listing is for; approving with none is still allowed,
   * it is just no longer silent.
   */
  const [approveOpen, setApproveOpen] = useState(false)

  return (
    <Container className="p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Production Runs</Heading>
          <Text className="text-ui-fg-subtle" size="small">
            Runs created for this design
          </Text>
        </div>
        <Link to="production-run">
          <Button variant="secondary" size="small">
            <Plus className="mr-1" />
            New Run
          </Button>
        </Link>
      </div>

      {/* #1898 — output review, gated on the runs and not on design.status. */}
      {runsAwaitingReview.length > 0 && (
        <div className="mx-3 mb-3 rounded-md border border-ui-border-base bg-ui-bg-subtle px-4 py-3">
          <div className="flex items-center justify-between gap-x-4">
            <div>
              <Text size="small" weight="plus" className="text-ui-fg-base">
                {runsAwaitingReview.length === 1
                  ? "1 run awaiting output review"
                  : `${runsAwaitingReview.length} runs awaiting output review`}
              </Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                Completed, but nobody has decided whether what they produced is
                acceptable. Approving lists the design as a product; rejecting
                records the decision and still leaves the partner owed for the
                work.
              </Text>
            </div>
            <div className="flex shrink-0 items-center gap-x-2">
              <Button
                size="small"
                variant="secondary"
                onClick={() => setReviewDecision("reject")}
              >
                Reject
              </Button>
              <Button size="small" onClick={() => setReviewDecision("approve")}>
                Review output
              </Button>
            </div>
          </div>
        </div>
      )}

      <ApproveDesignDialog
        design={design}
        open={approveOpen}
        onClose={() => setApproveOpen(false)}
      />

      <RunOutputReviewPanel
        decision={reviewDecision}
        runIds={runsAwaitingReview.map((r) => String(r.id))}
        onClose={() => setReviewDecision(null)}
        onApplied={() => setReviewDecision(null)}
      />

      {/* Review banner */}
      {isInReview && (
        <div className="mx-3 mb-3 rounded-md border border-ui-border-base bg-ui-bg-subtle px-4 py-3">
          <div className="flex items-center justify-between">
            <div>
              <Text size="small" weight="plus" className="text-ui-fg-base">
                Awaiting Review
              </Text>
              <Text size="xsmall" className="text-ui-fg-subtle">
                Partner has marked work as finished. Review the notes below and approve when ready.
              </Text>
            </div>
            <Button size="small" onClick={() => setApproveOpen(true)}>
              Approve Design
            </Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <Skeleton className="h-7 w-full" />
      ) : (
        <div className="txt-small flex flex-col gap-3 px-3 pb-4">
          {!runs.length ? (
            <div className="flex items-center justify-center py-4 w-full">
              <Text className="text-ui-fg-subtle">No production runs yet</Text>
            </div>
          ) : (
            (() => {
              // A run is a "parent" when another run in the list references it
              // via parent_run_id. Parent runs are aggregators — the actual
              // dispatch happens on their children, so the parent itself
              // should never show a Dispatch button.
              const parentIds = new Set<string>()
              for (const r of runs as any[]) {
                if (r?.parent_run_id) parentIds.add(String(r.parent_run_id))
              }
              return runs.map((run: any) => (
                <ProductionRunRow
                  key={String(run.id)}
                  run={run}
                  partnerNameMap={partnerNameMap}
                  isParent={parentIds.has(String(run.id))}
                />
              ))
            })()
          )}
        </div>
      )}
    </Container>
  )
}

const ProductionRunRow = ({
  run,
  partnerNameMap = {},
  isParent = false,
}: {
  run: any
  partnerNameMap?: Record<string, string>
  isParent?: boolean
}) => {
  const id = String(run.id)
  const status = String(run.status || "-")
  const dispatchState = String(run.dispatch_state || "idle")
  const partnerId = run.partner_id ? String(run.partner_id) : "-"
  const quantity = run.quantity ?? "-"
  const canCancel = !["completed", "cancelled"].includes(status)
  // Dispatch is only meaningful for leaf runs that have a partner, haven't
  // entered the dispatch workflow yet, and haven't already been dispatched.
  const canDispatch =
    status === "approved" &&
    dispatchState === "idle" &&
    !run.dispatch_completed_at &&
    !!run.partner_id &&
    !isParent

  const cancelRun = useCancelProductionRun(id)

  const handleCancel = async (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      await cancelRun.mutateAsync({ reason: "Admin cancelled from design page" })
      toast.success("Production run cancelled")
    } catch (err: any) {
      toast.error(err?.message || "Failed to cancel")
    }
  }

  const finishNotes = run.finish_notes
  const completionNotes = run.completion_notes
  const partnerCost = run.partner_cost_estimate
  const hasReviewInfo = finishNotes || completionNotes || partnerCost

  // The decision on what a run PRODUCED is its own axis: a rejected run stays
  // `completed`, so the status badge alone cannot show it (#1927).
  const decision: "approved" | "rejected" | null = run.approval_decision ?? null
  const decidedAt = run.approval_decided_at
    ? new Date(run.approval_decided_at).toLocaleString()
    : null
  const decisionReason = run.approval_reason

  return (
    <div className="rounded-md shadow-elevation-card-rest bg-ui-bg-component transition-colors">
      <Link
        to={`/production-runs/${id}`}
        className="outline-hidden focus-within:shadow-borders-interactive-with-focus [&:hover>div]:bg-ui-bg-component-hover"
      >
        <div className="px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-col overflow-hidden">
              <span className="text-ui-fg-base font-medium truncate">
                {run.run_type === "sample" ? "Sample" : "Production"} Run
                {isParent ? " (parent)" : ""}
              </span>
              <span className="text-ui-fg-subtle text-xs truncate">
                {isParent
                  ? "Aggregator — dispatch happens on child runs"
                  : partnerId !== "-"
                    ? `Partner: ${partnerNameMap[partnerId] || partnerId}`
                    : "No partner assigned"}
                {quantity !== "-" ? ` · Qty: ${quantity}` : ""}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Badge color={statusColor(status)}>{status.replace(/_/g, " ")}</Badge>
              {decision && (
                <Badge color={decision === "rejected" ? "red" : "green"}>
                  {decision === "rejected" ? "Output rejected" : "Output approved"}
                </Badge>
              )}
              {canDispatch && (
                <Link
                  to={`/production-runs/${id}/dispatch`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button size="small" variant="secondary">
                    Dispatch
                  </Button>
                </Link>
              )}
              {canCancel && (
                <Button
                  size="small"
                  variant="danger"
                  isLoading={cancelRun.isPending}
                  onClick={handleCancel}
                >
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </div>
      </Link>

      {decision && (decidedAt || decisionReason) && (
        <div className="border-t px-4 py-2">
          <Text size="xsmall" weight="plus" className="text-ui-fg-subtle">
            {decision === "rejected" ? "Rejected" : "Approved"}
            {decidedAt ? ` on ${decidedAt}` : ""}
          </Text>
          {decisionReason && <Text size="xsmall">{decisionReason}</Text>}
        </div>
      )}

      {/* Review info — shown when partner has submitted notes/cost */}
      {hasReviewInfo && (
        <div className="border-t px-4 py-2">
          {finishNotes && (
            <div className="mb-1">
              <Text size="xsmall" weight="plus" className="text-ui-fg-subtle">Finish Notes</Text>
              <Text size="xsmall">{finishNotes}</Text>
            </div>
          )}
          {completionNotes && (
            <div className="mb-1">
              <Text size="xsmall" weight="plus" className="text-ui-fg-subtle">Completion Notes</Text>
              <Text size="xsmall">{completionNotes}</Text>
            </div>
          )}
          {partnerCost && (
            <div>
              <Text size="xsmall" weight="plus" className="text-ui-fg-subtle">Partner Cost Estimate</Text>
              <Text size="xsmall">{partnerCost}</Text>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
