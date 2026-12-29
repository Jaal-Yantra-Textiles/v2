import { Container, Heading, StatusBadge, Text } from "@medusajs/ui"
import { useTranslation } from "react-i18next"

import { RunStagePanel } from "./run-stage-panel"

/** A later maker's job before the earlier maker's pieces are in: what it is, what it waits for, count them in. */
export const WaitingJob = ({ run }: { run: Record<string, any> }) => {
  const { t } = useTranslation()
  const name: string | undefined = run.snapshot?.design?.name
  const quantity = Number(run.quantity) || 0

  return (
    <Container className="divide-y p-0">
      <div className="flex items-start justify-between gap-x-4 px-6 py-4">
        <div className="min-w-0">
          <Heading level="h1">{name || t("partner.workOrders.waitingJob.heading")}</Heading>
          {quantity ? (
            <Text size="small" className="text-ui-fg-subtle">
              {t("partner.workOrders.waitingJob.pieces", { count: quantity })}
            </Text>
          ) : null}
        </div>
        <StatusBadge color="orange">{t("partner.workOrders.waitingJob.status")}</StatusBadge>
      </div>
      <Text size="small" className="text-ui-fg-subtle px-6 py-4">
        {t("partner.workOrders.waitingJob.text")}
      </Text>
      <RunStagePanel runId={run.id} className="px-6 py-4" />
    </Container>
  )
}
