import { Badge, Button, Container, Heading, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { SectionSkeleton } from "../../../../components/common/skeleton"
import { usePartnerDesignInventory } from "../../../../hooks/api/partner-design-inventory"
import { PartnerDesign } from "../../../../hooks/api/partner-designs"
import { useDesignEstimateRequests } from "../../../../hooks/api/partner-estimate-requests"
import { useDesignJytMaterials } from "../../../../hooks/api/partner-jyt-materials"
import { StepActionSpec, designMilestones, designNextStep, latestRound, nextStepActions } from "../../../../lib/design-next-step"
import { PayEstimateButton, stageAnchorId } from "./design-estimates-section"

const BADGE = { act: "blue", wait: "orange", done: "green" } as const

export const scrollToStage = (requestId: string | null) => {
  if (!requestId) return
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  document
    .getElementById(stageAnchorId(requestId))
    ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" })
}

/**
 * Everything the next step is worked out from, and the step in words. The
 * list card below and the board's dark band both read this one hook, so the
 * two views can never say different things.
 */
export const useDesignNextStep = (design: PartnerDesign) => {
  const { t } = useTranslation()
  const isOwner = !!design.is_owner
  const { estimate_requests, isPending: requestsPending } = useDesignEstimateRequests(design.id, isOwner)
  const { inventory_items, isPending: materialsPending } = usePartnerDesignInventory(design.id, { enabled: isOwner })
  const { materials: jytLines, isLoading: linesLoading } = useDesignJytMaterials(design.id, { enabled: isOwner })

  const input = { materials: inventory_items.length, jytLines, requests: estimate_requests }
  const step = designNextStep(input)
  const milestones = designMilestones(input)

  const maker = step.estimate?.maker.name || t("partner.designs.nextStep.maker")
  const blocked = step.key === "wait_for_estimates" && step.count === 0
  const title = blocked
    ? t("partner.designs.nextStep.wait_for_estimates.titleBlocked")
    : t(`partner.designs.nextStep.${step.key}.title`, { count: step.count, maker })
  const description = t(`partner.designs.nextStep.${step.key}.description`, { maker })
  const stageLabel =
    step.stage != null && step.stages > 1 && step.technique
      ? t("partner.designs.nextStep.stageOf", {
          stage: step.stage,
          stages: step.stages,
          work: step.technique.replace(/_/g, " "),
        })
      : null
  const actions = nextStepActions(step, design.id)
  /** The full bill (with its pay link) for a "pay" action: it is on the loaded request, not the step. */
  const billFor = (responseId: string) =>
    estimate_requests.flatMap((r) => r.estimates).find((e) => e.response_id === responseId)?.bill ?? null

  return {
    // Until both are in, "add materials" would flash on a design that has them.
    isPending: !isOwner || requestsPending || materialsPending,
    step,
    milestones,
    title,
    description,
    stageLabel,
    actions,
    billFor,
    /** The order in hand: earlier orders of the same design are left out. */
    requests: latestRound(estimate_requests),
    materials: inventory_items,
    jytLines,
    linesLoading,
  }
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
  const next = useDesignNextStep(design)
  // The hook stays pending for someone who does not own the design: nothing is coming.
  if (next.isPending) return design.is_owner ? <SectionSkeleton rows={1} /> : null
  const { step, milestones } = next

  return (
    <Container className="divide-y p-0" data-testid="design-next-step">
      <div className="flex flex-col gap-y-4 px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-x-6">
        <div className="flex min-w-0 flex-col gap-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge size="2xsmall" color={BADGE[step.kind]}>
              {t(`partner.designs.nextStep.badge.${step.kind}`)}
            </Badge>
            {next.stageLabel ? (
              <Text size="xsmall" className="text-ui-fg-subtle">
                {next.stageLabel}
              </Text>
            ) : null}
          </div>
          <Heading level="h2">{next.title}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {next.description}
          </Text>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {next.actions.map((a, i) => (
            <StepAction key={i} action={a} stepKey={step.key} billFor={next.billFor} />
          ))}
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

/** One button of the step, in the app's own look. What it does comes from `nextStepActions`. */
const StepAction = ({
  action,
  stepKey,
  billFor,
}: {
  action: StepActionSpec
  stepKey: ReturnType<typeof useDesignNextStep>["step"]["key"]
  billFor: ReturnType<typeof useDesignNextStep>["billFor"]
}) => {
  const { t } = useTranslation()
  if (action.type === "pay") {
    const bill = billFor(action.responseId)
    return bill ? <PayEstimateButton bill={bill} /> : null
  }
  const label = t(`partner.designs.nextStep.${stepKey}.${action.label}` as "partner.designs.nextStep.add_materials.action")
  const variant = action.primary ? "primary" : "secondary"
  if (action.type === "scroll") {
    return (
      <Button size="small" variant={variant} onClick={() => scrollToStage(action.requestId)}>
        {label}
      </Button>
    )
  }
  if (action.type === "external") {
    return (
      <Button size="small" variant={variant} asChild>
        <a href={action.href} target="_blank" rel="noreferrer">
          {label}
        </a>
      </Button>
    )
  }
  return (
    <Button size="small" variant={variant} asChild>
      <Link to={action.to}>{label}</Link>
    </Button>
  )
}
