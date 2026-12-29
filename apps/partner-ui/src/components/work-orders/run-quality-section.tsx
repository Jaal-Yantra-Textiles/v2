import { Badge, Button, Drawer, Heading, Label, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { partnerProductionRunsQueryKeys } from "../../hooks/api/partner-production-runs"
import { useEstimateJobCheck } from "../../hooks/api/partner-estimate-requests"
import { runQualityQueryKeys, useRunQuality, type RunQuality } from "../../hooks/api/partner-run-quality"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { money } from "../../lib/payment-submission-money"
import { queryClient } from "../../lib/query-client"
import { lastDay, ReportFailedDrawer } from "./report-failed-drawer"
import { openReworkTaskId, qualityRows, showQuality, type QualityRow } from "../../lib/run-quality"

/**
 * Pieces that did not pass. The producer checks the maker's work here and
 * sends it back; the maker sees what to redo and the pay that waits for it.
 * `runId` is the maker's run, for both.
 */
export const RunQualitySection = ({ runId }: { runId: string }) => {
  const { t } = useTranslation()
  const { data, isPending, isError, refetch } = useRunQuality(runId)
  const [checking, setChecking] = useState(false)
  const [reporting, setReporting] = useState(false)

  if (isPending) return null
  if (isError) {
    return (
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.workOrders.quality.loadError")}
        </Text>
        <Button size="small" variant="secondary" onClick={() => void refetch()}>
          {t("partner.workOrders.pieces.retry")}
        </Button>
      </div>
    )
  }
  if (!showQuality(data)) return null

  const rows = qualityRows(data)
  const producer = data.viewer === "producer"
  const canCheck = producer && data.job?.state === "awaiting_check"
  const report = producer && data.report?.open ? data.report : null
  const reworkTask = producer ? null : openReworkTaskId(data)

  return (
    <div className="flex flex-col gap-y-4 px-6 py-4">
      <div className="flex items-center justify-between gap-x-4">
        <Heading level="h3">{t("partner.workOrders.quality.heading")}</Heading>
        {canCheck ? (
          <Button size="small" onClick={() => setChecking(true)}>
            {t("partner.workOrders.quality.check")}
          </Button>
        ) : reworkTask ? (
          <Button size="small" asChild>
            <Link to={`/tasks/${reworkTask}`}>{t("partner.workOrders.quality.openRework")}</Link>
          </Button>
        ) : report ? (
          <Button size="small" variant="secondary" onClick={() => setReporting(true)}>
            {t("partner.workOrders.quality.report.button")}
          </Button>
        ) : null}
      </div>

      {data.job?.state === "rework" ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t(producer ? "partner.workOrders.quality.makerReworking" : "partner.workOrders.quality.youRework", {
            n: data.job.reworks_used,
            max: data.job.reworks_allowed,
          })}
        </Text>
      ) : canCheck ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.workOrders.quality.readyToCheck")}
        </Text>
      ) : report ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.workOrders.quality.report.hint", { date: lastDay(report.until) })}
        </Text>
      ) : null}

      {data.pay_hold ? <PayHold hold={data.pay_hold} /> : null}
      {data.maker_pay_waits ? (
        <Text size="small" className="text-ui-fg-subtle" data-testid="maker-pay-waits">
          {t("partner.workOrders.quality.makerPayWaits")}
        </Text>
      ) : null}

      {rows.length ? (
        <div className="flex flex-col gap-y-3">
          {rows.map((r) => (
            <QualityLine key={r.id} row={r} />
          ))}
        </div>
      ) : null}

      {checking && data.job ? <CheckDrawer job={data.job} runId={runId} onClose={() => setChecking(false)} /> : null}
      {reporting && report ? (
        <ReportFailedDrawer runId={runId} report={report} onClose={() => setReporting(false)} />
      ) : null}
    </div>
  )
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })

const PayHold = ({ hold }: { hold: NonNullable<RunQuality["pay_hold"]> }) => {
  const { t } = useTranslation()
  const cancelled = hold.reason === "job_cancelled"
  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-1 rounded-lg px-4 py-3" data-testid="pay-hold">
      <Text size="small" leading="compact" weight="plus">
        {cancelled
          ? t("partner.workOrders.quality.notPaid")
          : t("partner.workOrders.quality.held", { amount: money(hold.amount, hold.currency_code) })}
      </Text>
      <Text size="small" className="text-ui-fg-subtle">
        {t(`partner.workOrders.quality.holdReason.${hold.reason}`, {
          date: hold.held_until ? day(hold.held_until) : "",
        })}
      </Text>
    </div>
  )
}

const QualityLine = ({ row }: { row: QualityRow }) => {
  const { t } = useTranslation()
  return (
    <div className="flex items-start justify-between gap-x-4">
      <div className="flex min-w-0 flex-col gap-y-1">
        <Text size="small" leading="compact" weight="plus">
          {row.quantity != null
            ? t("partner.workOrders.quality.piecesFailed", { count: row.quantity })
            : t("partner.workOrders.quality.checkFailed", { date: day(row.created_at) })}
        </Text>
        {row.by === "producer" ? (
          <Text size="xsmall" className="text-ui-fg-muted">
            {t("partner.workOrders.quality.afterPass", { date: day(row.created_at) })}
          </Text>
        ) : null}
        {row.text ? (
          <Text size="small" className="text-ui-fg-subtle whitespace-pre-line break-words">
            {row.text}
          </Text>
        ) : null}
        {row.photos.length ? (
          <div className="flex flex-wrap gap-2">
            {row.photos.map((url, i) => (
              <a key={url} href={url} target="_blank" rel="noreferrer">
                <img
                  src={url}
                  alt={t("partner.workOrders.quality.photo", { n: i + 1 })}
                  className="shadow-borders-base size-14 rounded-md object-cover"
                />
              </a>
            ))}
          </div>
        ) : null}
      </div>
      <Badge size="2xsmall" color={row.color} className="shrink-0">
        {t(`partner.workOrders.quality.state.${row.state}`)}
      </Badge>
    </div>
  )
}

export const CheckDrawer = ({
  job,
  runId,
  onClose,
}: {
  job: Pick<NonNullable<RunQuality["job"]>, "id" | "reworks_used" | "reworks_allowed">
  runId: string
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const [notes, setNotes] = useState("")
  const [sending, setSending] = useState<"passed" | "failed" | null>(null)
  const check = useEstimateJobCheck(job.id)
  // The server's rule: the failure after the last rework returns the money.
  const last = job.reworks_used >= job.reworks_allowed

  const send = async (result: "passed" | "failed") => {
    if (result === "failed" && last) {
      const ok = await prompt({
        title: t("partner.workOrders.quality.closeTitle"),
        description: t("partner.workOrders.quality.closeText"),
        confirmText: t("partner.workOrders.quality.closeConfirm"),
        cancelText: t("actions.cancel"),
      })
      if (!ok) return
    }
    setSending(result)
    try {
      await check.mutateAsync({ result, ...(notes.trim() ? { notes: notes.trim() } : {}) })
      toast.success(
        t(
          result === "passed"
            ? "partner.workOrders.quality.passedToast"
            : last
              ? "partner.workOrders.quality.closedToast"
              : "partner.workOrders.quality.reworkToast"
        )
      )
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    } finally {
      setSending(null)
      void queryClient.invalidateQueries({ queryKey: runQualityQueryKeys.detail(runId) })
      void queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.all })
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t("partner.workOrders.quality.check")}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">{t("partner.workOrders.quality.checkText")}</Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-2 overflow-y-auto">
          <Label size="small" weight="plus" htmlFor="quality-notes">
            {t("partner.workOrders.quality.notesLabel")}
          </Label>
          <Textarea
            id="quality-notes"
            rows={4}
            maxLength={2000}
            value={notes}
            placeholder={t("partner.workOrders.quality.notesPlaceholder")}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Text size="small" className="text-ui-fg-subtle">
            {last
              ? t("partner.workOrders.quality.lastHint")
              : t("partner.workOrders.quality.reworkHint", { n: job.reworks_used + 1, max: job.reworks_allowed })}
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button
            size="small"
            variant={last ? "danger" : "secondary"}
            disabled={!notes.trim() || !!sending}
            isLoading={sending === "failed"}
            onClick={() => void send("failed")}
          >
            {t(last ? "partner.workOrders.quality.closeConfirm" : "partner.workOrders.quality.askRework")}
          </Button>
          <Button size="small" disabled={!!sending} isLoading={sending === "passed"} onClick={() => void send("passed")}>
            {t("partner.workOrders.quality.pass")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
