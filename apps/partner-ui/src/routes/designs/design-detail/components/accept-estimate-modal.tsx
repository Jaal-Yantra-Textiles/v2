import { Button, FocusModal, Heading, Text } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { InfoLayer } from "../../../../components/common/info-layer"
import { StackedModalProvider } from "../../../../components/modals/stacked-modal-provider"
import { RunStepsPicker } from "../../../../components/work-orders/run-steps-picker"
import { usePartnerTaskTemplates } from "../../../../hooks/api/partner-task-templates"
import type { MakerEstimate } from "../../../../hooks/api/partner-estimate-requests"
import { money } from "../../../../lib/payment-submission-money"
import { resolveRunSteps } from "../../../../lib/run-steps"

/** Whole-unit half of the total, never under 1: the same deposit the bill asks for. */
const depositOf = (total: number | null) => Math.max(1, Math.round(Math.round(Number(total)) / 2))

/** Taking a maker's estimate: what it costs now, and the steps the maker works through. */
export const AcceptEstimateModal = ({
  estimate,
  technique,
  lastSteps,
  isPending,
  onAccept,
  onClose,
}: {
  estimate: MakerEstimate
  technique: string
  /** The steps picked for this kind of work on the design before; the job starts from them. */
  lastSteps?: string[] | null
  isPending: boolean
  onAccept: (steps: string[] | null) => void
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const [steps, setSteps] = useState<string[] | null>(null)
  const { data: templates } = usePartnerTaskTemplates(technique)
  const [reused, setReused] = useState(false)
  useEffect(() => {
    if (!templates || !lastSteps?.length) return
    // Steps removed since are left out; with none left, JYT's own apply.
    const kept = resolveRunSteps(templates.task_templates, templates.default_ids ?? [], lastSteps).steps.map(
      (x) => x.id
    )
    if (!kept.length) return
    setSteps((now) => now ?? kept)
    setReused(true)
    // Once, when the steps arrive: later edits are the producer's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!templates])
  const name = estimate.maker.name ?? t("partner.designs.acceptEstimate.aMaker")
  const facts: Array<[string, string]> = [
    [t("partner.designs.acceptEstimate.total"), money(estimate.total, estimate.currency_code)],
    [t("partner.designs.acceptEstimate.pieces"), String(estimate.quantity ?? "—")],
    ...(estimate.lead_time_days
      ? [
          [
            t("partner.designs.acceptEstimate.time"),
            t("partner.designs.acceptEstimate.days", {
              count: estimate.lead_time_days,
            }),
          ] as [string, string],
        ]
      : []),
    [t("partner.designs.acceptEstimate.deposit"), money(depositOf(estimate.total), estimate.currency_code)],
  ]

  return (
    <FocusModal open onOpenChange={(open) => !open && onClose()}>
      <FocusModal.Content>
        <StackedModalProvider onOpenChange={() => {}}>
          <FocusModal.Header />
          <FocusModal.Body className="flex flex-1 flex-col items-center overflow-y-auto">
            <div className="flex w-full max-w-[640px] flex-col gap-y-8 px-4 py-10 sm:py-16">
              <div className="flex flex-col gap-y-1">
                <FocusModal.Title asChild>
                  <Heading>{t("partner.designs.acceptEstimate.heading", { name })}</Heading>
                </FocusModal.Title>
                <FocusModal.Description asChild>
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("partner.designs.acceptEstimate.text")}
                  </Text>
                </FocusModal.Description>
                <InfoLayer
                  id="how-paying-works"
                  link={t("partner.designs.acceptEstimate.how")}
                  title={t("partner.designs.acceptEstimate.how")}
                >
                  {(["how1", "how2", "how3"] as const).map((k) => (
                    <Text key={k} size="small">
                      {t(`partner.designs.acceptEstimate.${k}`)}
                    </Text>
                  ))}
                </InfoLayer>
              </div>
              <div className="shadow-borders-base divide-y rounded-lg">
                {facts.map(([label, value]) => (
                  <div key={label} className="grid grid-cols-2 items-center px-4 py-3">
                    <Text size="small" leading="compact" weight="plus">
                      {label}
                    </Text>
                    <Text size="small" leading="compact" className="text-ui-fg-subtle">
                      {value}
                    </Text>
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-y-2">
                <RunStepsPicker technique={technique} value={steps} onChange={setSteps} />
                {reused ? (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("partner.designs.acceptEstimate.sameSteps")}
                  </Text>
                ) : null}
              </div>
            </div>
          </FocusModal.Body>
          <FocusModal.Footer>
            <Button size="small" variant="secondary" onClick={onClose}>
              {t("actions.cancel")}
            </Button>
            <Button size="small" isLoading={isPending} onClick={() => onAccept(steps)}>
              {t("partner.designs.acceptEstimate.confirm")}
            </Button>
          </FocusModal.Footer>
        </StackedModalProvider>
      </FocusModal.Content>
    </FocusModal>
  )
}
