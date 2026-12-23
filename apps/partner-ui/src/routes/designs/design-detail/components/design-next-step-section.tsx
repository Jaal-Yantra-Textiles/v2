import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { usePartnerDesignInventory } from "../../../../hooks/api/partner-design-inventory"
import { PartnerDesign } from "../../../../hooks/api/partner-designs"
import { useDesignEstimateRequests } from "../../../../hooks/api/partner-estimate-requests"
import { useDesignJytMaterials } from "../../../../hooks/api/partner-jyt-materials"
import { NextStep, designMilestones, designNextStep } from "../../../../lib/design-next-step"
import { PayEstimateButton, stageAnchorId } from "./design-estimates-section"

const BADGE = { act: "blue", wait: "orange", done: "green" } as const

const scrollToStage = (requestId: string | null) => {
  if (!requestId) return
  document.getElementById(stageAnchorId(requestId))?.scrollIntoView({ behavior: "smooth", block: "start" })
}

/**
 * #2947 — "what do I do now?" for the partner's own design, in one card at the
 * top of the page: the step, one line on why, and ONE main button.
 *
 * The rule lives in `lib/design-next-step.ts` (pure, tested). This component
 * only loads what the page already loads and turns the step into words and a
 * button. Owner only: a maker who was merely given the design has their own
 * next step on the job itself.
 */
export const DesignNextStepSection = ({ design }: { design: PartnerDesign }) => {
  const { t } = useTranslation()
  const isOwner = !!design.is_owner
  const { estimate_requests, isPending: requestsPending } = useDesignEstimateRequests(design.id, isOwner)
  const { inventory_items, isPending: materialsPending } = usePartnerDesignInventory(design.id, { enabled: isOwner })
  const { materials: jytLines } = useDesignJytMaterials(design.id, { enabled: isOwner })

  // Until both are in, "add materials" would flash on a design that has them.
  if (!isOwner || requestsPending || materialsPending) return null

  const input = { materials: inventory_items.length, jytLines, requests: estimate_requests }
  const step = designNextStep(input)
  const milestones = designMilestones(input)

  const maker = step.estimate?.maker.name || t("partner.designs.nextStep.maker")
  const blocked = step.key === "wait_for_estimates" && step.count === 0
  const title = blocked
    ? t("partner.designs.nextStep.wait_for_estimates.titleBlocked")
    : t(`partner.designs.nextStep.${step.key}.title`, { count: step.count, maker })
  const description = t(`partner.designs.nextStep.${step.key}.description`, { maker })

  return (
    <Container className="divide-y p-0" data-testid="design-next-step">
      <div className="flex flex-col gap-y-4 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-x-6">
        <div className="flex min-w-0 flex-col gap-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge size="2xsmall" color={BADGE[step.kind]}>
              {t(`partner.designs.nextStep.badge.${step.kind}`)}
            </Badge>
            {step.stage != null && step.stages > 1 && step.technique ? (
              <Text size="xsmall" className="text-ui-fg-subtle">
                {t("partner.designs.nextStep.stageOf", {
                  stage: step.stage,
                  stages: step.stages,
                  work: step.technique.replace(/_/g, " "),
                })}
              </Text>
            ) : null}
          </div>
          <Heading level="h2">{title}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {description}
          </Text>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <StepAction step={step} designId={design.id} requests={estimate_requests} />
        </div>
      </div>

      <ol className="flex flex-wrap items-center gap-2 px-6 py-3">
        {milestones.map((m, i) => (
          <li key={m.key} className="flex items-center gap-x-2">
            <Badge size="2xsmall" color={m.done ? "green" : m.current ? "blue" : "grey"}>
              {m.done ? "✓" : i + 1} {t(`partner.designs.nextStep.milestones.${m.key}`)}
            </Badge>
            {i < milestones.length - 1 && <span className="text-ui-fg-muted">→</span>}
          </li>
        ))}
      </ol>
    </Container>
  )
}

/**
 * The one main button for the step (plus, for "add materials", the second way
 * to do the same thing). Links are absolute: this page also renders nested
 * under an order, where the design's own child routes do not exist.
 */
const StepAction = ({
  step,
  designId,
  requests,
}: {
  step: NextStep
  designId: string
  requests: ReturnType<typeof useDesignEstimateRequests>["estimate_requests"]
}) => {
  const { t } = useTranslation()
  const base = `/designs/${designId}`
  const jobLink = step.estimate?.job?.producer_run_id ? `/production-runs/${step.estimate.job.producer_run_id}` : null

  switch (step.key) {
    case "add_materials":
      return (
        <>
          <Button size="small" asChild>
            <Link to={`${base}/add-inventory`}>{t("partner.designs.nextStep.add_materials.action")}</Link>
          </Button>
          <Button size="small" variant="secondary" asChild>
            <Link to={`/orders/purchases/create?design=${designId}`}>
              {t("partner.designs.nextStep.add_materials.fromJyt")}
            </Link>
          </Button>
        </>
      )
    case "ask_makers":
    case "ask_again":
      return (
        <Button size="small" asChild>
          <Link to={`${base}/estimate-request`}>{t(`partner.designs.nextStep.${step.key}.action`)}</Link>
        </Button>
      )
    case "choose_estimate":
      return (
        <Button size="small" onClick={() => scrollToStage(step.requestId)}>
          {t("partner.designs.nextStep.choose_estimate.action")}
        </Button>
      )
    case "wait_for_estimates":
      return (
        <Button size="small" variant="secondary" onClick={() => scrollToStage(step.requestId)}>
          {t("partner.designs.nextStep.wait_for_estimates.action")}
        </Button>
      )
    case "pay_deposit":
    case "pay_balance": {
      // The full bill (with its pay link) is on the loaded request, not the step.
      const bill = requests
        .flatMap((r) => r.estimates)
        .find((e) => e.response_id === step.estimate?.response_id)?.bill
      return bill ? <PayEstimateButton bill={bill} /> : null
    }
    case "check_work": {
      const taskId = step.estimate?.bill?.quality_check_task_id
      return taskId ? (
        <Button size="small" asChild>
          <Link to={`/tasks/${taskId}`}>{t("partner.designs.nextStep.check_work.action")}</Link>
        </Button>
      ) : null
    }
    case "pay_material":
      return step.jytLine?.pay_link ? (
        <Button size="small" asChild>
          <a href={step.jytLine.pay_link} target="_blank" rel="noreferrer">
            {t("partner.designs.nextStep.pay_material.action")}
          </a>
        </Button>
      ) : null
    case "wait_for_maker":
    case "wait_for_pieces":
    case "in_production":
    case "wait_for_check":
    case "wait_for_rework":
      return jobLink ? (
        <Button size="small" variant="secondary" asChild>
          <Link to={jobLink}>{t(`partner.designs.nextStep.${step.key}.action`)}</Link>
        </Button>
      ) : null
    default:
      return null
  }
}
