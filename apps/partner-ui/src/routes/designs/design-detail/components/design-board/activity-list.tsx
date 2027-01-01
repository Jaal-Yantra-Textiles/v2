import { CheckMini, ChevronRightMini } from "@medusajs/icons"
import { Container, Heading, StatusBadge, Text, clx } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { Skeleton } from "../../../../../components/common/skeleton"
import {
  type DesignPlan,
  type PlanStep,
  type PlanStepState,
  type Say,
  phaseTime,
  fabricLine,
  missingLine,
  parcelNumber,
  parcelWord,
  piecesLine,
  stepDays,
  stepTitle,
  whoText,
} from "../../../../../lib/design-plan"
import type { PlanHighlight } from "./use-plan-highlight"

export const STATE_COLOR: Record<PlanStepState, "green" | "orange" | "blue" | "grey" | "red"> = {
  done: "green",
  your_turn: "orange",
  in_progress: "blue",
  waiting: "grey",
  later: "grey",
  problem: "red",
}

/** The steps to make this design, in phases: who does each, where it stands and how long it takes. */
export const ActivityList = ({
  plan,
  highlight,
  onOpen,
}: {
  plan: DesignPlan
  highlight: PlanHighlight
  onOpen: (step: PlanStep) => void
}) => {
  const { t } = useTranslation()
  const say = t as unknown as Say
  const phases = plan.phases.filter((p) => p.steps.length)
  let n = 0

  return (
    <Container className="flex flex-col gap-y-5 p-3" role="region" aria-labelledby="jyt-activities" data-testid="design-activities">
      <Heading level="h2" id="jyt-activities" className="px-2 pt-1">
        {t("partner.designs.activity.heading")}
      </Heading>
      {phases.map((phase) => {
        const total = phaseTime(phase, say)
        const notes = [fabricLine(phase, say), piecesLine(phase, say), missingLine(phase, say)].filter(Boolean)
        return (
          <section key={phase.key} aria-labelledby={`jyt-phase-${phase.key}`} data-testid={`phase-${phase.key}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-2">
              <Heading level="h3" id={`jyt-phase-${phase.key}`}>
                {phase.pieces && phase.key !== "design"
                  ? say(`partner.designs.activity.phase.${phase.key}_count`, { count: phase.pieces })
                  : say(`partner.designs.activity.phase.${phase.key}`)}
              </Heading>
              {phase.key !== "design" || total ? (
                <Text size="small" className="text-ui-fg-subtle" data-testid={`total-${phase.key}`}>
                  {total ?? t("partner.designs.activity.days.totalUnknown")}
                </Text>
              ) : null}
            </div>
            {notes.map((line) => (
              <Text key={line} size="small" className="text-ui-fg-subtle break-words px-2">
                {line}
              </Text>
            ))}
            <ol className="m-0 mt-2 flex list-none flex-col gap-y-1 p-0">
              {phase.steps.map((step) => {
                n += 1
                const title = stepTitle(step, phase.pieces, say)
                // The parcel of a step that is still open: courier, number and where it is.
                const number = step.state === "done" ? null : parcelNumber(step.parcel)
                const where = step.state === "done" ? null : parcelWord(step.parcel, say)
                const waiting = where && step.parcel?.waiting_for_jyt
                return (
                  <li key={step.id} className="jyt-step relative flex rounded-lg" {...highlight.row(step.id)}>
                   <div className="flex min-w-0 flex-1 flex-col">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-current={step.state === "your_turn" ? "step" : undefined}
                      className="focus-visible:shadow-borders-focus flex min-w-0 flex-1 items-start gap-x-3 rounded-lg px-2 py-2 text-left outline-none"
                      // A finger's first tap shows its tiles; the arrow opens it.
                      onClick={() => !highlight.isTouch() && onOpen(step)}
                    >
                      <span
                        aria-hidden="true"
                        className={clx(
                          "txt-compact-xsmall-plus mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                          step.state === "done"
                            ? "bg-ui-tag-green-bg text-ui-tag-green-icon"
                            : step.state === "your_turn"
                            ? "bg-ui-tag-orange-bg text-ui-tag-orange-text"
                            : "bg-ui-bg-component text-ui-fg-subtle"
                        )}
                      >
                        {step.state === "done" ? <CheckMini /> : n}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-2 gap-y-1">
                        <span className="min-w-0 flex-[1_1_120px]">
                          <span className="txt-compact-small-plus text-ui-fg-base block break-words">{title}</span>
                          <span className="txt-small text-ui-fg-subtle block break-words">
                            {/* "6 days" stays on one line. */}
                            {[whoText(step.who, say), stepDays(step, say)?.replace(/ /g, "\u00a0")].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <StatusBadge color={STATE_COLOR[step.state] ?? "grey"} className="shrink-0 whitespace-nowrap">
                          {say(`partner.designs.activity.state.${step.state}`)}
                        </StatusBadge>
                      </span>
                    </button>
                    {(number || waiting) && (
                      // Outside the row's button: a link cannot live inside one.
                      <Text size="small" className="text-ui-fg-subtle break-words pb-2 pl-11 pr-2" data-testid={`step-parcel-${step.id}`}>
                        {number &&
                          (number.href ? (
                            <a href={number.href} target="_blank" rel="noreferrer" className="text-ui-fg-interactive hover:underline">
                              {number.text}
                            </a>
                          ) : (
                            number.text
                          ))}
                        {number && where ? " · " : null}
                        {where}
                      </Text>
                    )}
                   </div>
                    <button
                      type="button"
                      // The row itself opens for a keyboard: one stop per step.
                      tabIndex={-1}
                      aria-haspopup="dialog"
                      aria-label={t("partner.designs.activity.open", { step: title })}
                      className="text-ui-fg-muted hover:text-ui-fg-base jyt-step-open flex shrink-0 items-center justify-center rounded-lg outline-none"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpen(step)
                      }}
                    >
                      <ChevronRightMini />
                    </button>
                  </li>
                )
              })}
            </ol>
          </section>
        )
      })}
    </Container>
  )
}

/** The list's place while the plan is read. */
export const ActivityListSkeleton = () => (
  <Container className="flex flex-col gap-y-5 p-3">
    <Skeleton className="mx-2 h-5 w-24" />
    {[4, 5].map((rows) => (
      <div key={rows} className="flex flex-col gap-y-3 px-2">
        <Skeleton className="h-5 w-40" />
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-x-3">
            <Skeleton className="size-6 shrink-0 rounded-full" />
            <div className="flex flex-1 flex-col gap-y-2">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-5 w-14" />
          </div>
        ))}
      </div>
    ))}
  </Container>
)
