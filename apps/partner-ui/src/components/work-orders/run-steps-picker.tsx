import { LockClosedSolid, XMarkMini } from "@medusajs/icons"
import { Badge, Button, IconButton, Label, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { TextSkeleton } from "../common/skeleton"
import { usePartnerTaskTemplates } from "../../hooks/api/partner-task-templates"
import { addableSteps, resolveRunSteps } from "../../lib/run-steps"
import { SortableList } from "../common/sortable-list"
import { Combobox } from "../inputs/combobox"
import { StackedDrawer } from "../modals"

/**
 * The steps of a run or a maker's job. Starts as JYT's steps for the
 * technique in one line; "Change" opens the list on top of the form (which
 * needs a `StackedModalProvider`). `value` stays null until
 * something is changed, and null is sent as nothing (the server's defaults).
 */
export const RunStepsPicker = ({
  technique,
  value,
  onChange,
}: {
  technique: string
  value: string[] | null
  onChange: (ids: string[] | null) => void
}) => {
  const { t } = useTranslation()
  const { data, isPending, isError } = usePartnerTaskTemplates(technique)

  if (isPending || isError) {
    return (
      <div className="flex flex-col gap-y-1">
        <Label size="small" weight="plus">
          {t("partner.workOrders.runSteps.heading")}
        </Label>
        {isError ? (
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.workOrders.runSteps.loadError")}
          </Text>
        ) : (
          <TextSkeleton characters={24} />
        )}
      </div>
    )
  }

  const templates = data.task_templates
  const { steps, jytCheck } = resolveRunSteps(templates, data.default_ids ?? [], value)
  const ids = steps.map((s) => s.id)
  const options = addableSteps(templates, steps).map((s) => ({
    value: s.id,
    label: s.owner === "partner" ? t("partner.workOrders.runSteps.yours", { name: s.name }) : s.name,
  }))

  return (
    <div className="flex items-center justify-between gap-x-4">
      <div className="flex min-w-0 flex-col gap-y-1">
        <Label size="small" weight="plus">
          {t("partner.workOrders.runSteps.heading")}
        </Label>
        <Text size="small" className="text-ui-fg-subtle">
          {[...steps, ...(jytCheck ? [jytCheck] : [])].map((s) => s.name).join(" → ") ||
            t("partner.workOrders.runSteps.none")}
        </Text>
      </div>
      <StackedDrawer id="run-steps">
        <StackedDrawer.Trigger asChild>
          <Button type="button" size="small" variant="secondary" className="shrink-0">
            {t("partner.workOrders.runSteps.change")}
          </Button>
        </StackedDrawer.Trigger>
        <StackedDrawer.Content aria-describedby={undefined}>
          <StackedDrawer.Header>
            <StackedDrawer.Title>{t("partner.workOrders.runSteps.heading")}</StackedDrawer.Title>
          </StackedDrawer.Header>
          <StackedDrawer.Body className="flex flex-1 flex-col gap-y-4 overflow-y-auto">
            <div className="shadow-borders-base divide-y overflow-hidden rounded-lg">
              <SortableList
                items={steps}
                onChange={(next) => onChange(next.map((s) => s.id))}
                renderItem={(step) => (
                  <SortableList.Item id={step.id} className="bg-ui-bg-base items-center gap-x-2 border-b px-2 py-1.5 last:border-b-0">
                    <SortableList.DragHandle />
                    <Text size="small" className="min-w-0 flex-1 truncate">
                      {step.name}
                    </Text>
                    {step.owner === "partner" ? (
                      <Badge size="2xsmall">{t("partner.workOrders.runSteps.yoursBadge")}</Badge>
                    ) : null}
                    <IconButton
                      type="button"
                      size="small"
                      variant="transparent"
                      disabled={steps.length === 1}
                      aria-label={t("partner.workOrders.runSteps.remove", { name: step.name })}
                      onClick={() => onChange(ids.filter((id) => id !== step.id))}
                    >
                      <XMarkMini />
                    </IconButton>
                  </SortableList.Item>
                )}
              />
              {jytCheck ? (
                <div className="bg-ui-bg-subtle flex items-center gap-x-2 px-2 py-2">
                  <div className="flex size-7 items-center justify-center">
                    <LockClosedSolid className="text-ui-fg-muted" />
                  </div>
                  <Text size="small" className="min-w-0 flex-1 truncate">
                    {jytCheck.name}
                  </Text>
                  <Text size="xsmall" className="text-ui-fg-subtle shrink-0">
                    {t("partner.workOrders.runSteps.alwaysLast")}
                  </Text>
                </div>
              ) : null}
            </div>
            {options.length ? (
              <Combobox
                value=""
                options={options}
                placeholder={t("partner.workOrders.runSteps.add")}
                aria-label={t("partner.workOrders.runSteps.add")}
                onChange={(id) => id && onChange([...ids, id])}
              />
            ) : null}
          </StackedDrawer.Body>
          <StackedDrawer.Footer>
            <Button type="button" size="small" variant="secondary" disabled={value === null} onClick={() => onChange(null)}>
              {t("partner.workOrders.runSteps.reset")}
            </Button>
            <StackedDrawer.Close asChild>
              <Button type="button" size="small">
                {t("partner.workOrders.runSteps.done")}
              </Button>
            </StackedDrawer.Close>
          </StackedDrawer.Footer>
        </StackedDrawer.Content>
      </StackedDrawer>
    </div>
  )
}
