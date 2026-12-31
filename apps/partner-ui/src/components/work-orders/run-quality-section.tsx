import { Badge, Button, Checkbox, Drawer, Heading, Label, RadioGroup, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { partnerProductionRunsQueryKeys } from "../../hooks/api/partner-production-runs"
import { useEstimateJobCheck } from "../../hooks/api/partner-estimate-requests"
import { runQualityQueryKeys, useFaultReply, useRunQuality, type RunQuality } from "../../hooks/api/partner-run-quality"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { money } from "../../lib/payment-submission-money"
import { queryClient } from "../../lib/query-client"
import { InspectionOnJob } from "./jyt-inspection"
import { lastDay, ReportFailedDrawer } from "./report-failed-drawer"
import { canAnswerFault, openReworkTaskId, qualityRows, showQuality, type QualityRow } from "../../lib/run-quality"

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
  const [answering, setAnswering] = useState(false)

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
  const answer = canAnswerFault(data)
  const fault = data.job?.state === "fault_asked" || data.job?.state === "fault_with_jyt" ? data.job.state : null
  const reworkTask = producer ? null : openReworkTaskId(data)

  return (
    <div className="flex flex-col gap-y-4 px-6 py-4">
      <div className="flex items-center justify-between gap-x-4">
        <Heading level="h3">{t("partner.workOrders.quality.heading")}</Heading>
        {canCheck ? (
          <Button size="small" onClick={() => setChecking(true)}>
            {t("partner.workOrders.quality.check")}
          </Button>
        ) : answer ? (
          <Button size="small" onClick={() => setAnswering(true)}>
            {t("partner.workOrders.quality.fault.answer")}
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
      ) : fault ? (
        <Text size="small" className="text-ui-fg-subtle" data-testid="fault-state">
          {t(`partner.workOrders.quality.fault.${data.viewer}.${fault}`)}
          {fault === "fault_asked" && data.job?.fault_answer_by
            ? ` ${t(producer ? "partner.workOrders.quality.fault.producerUntil" : "partner.workOrders.quality.fault.makerUntil", { date: moment(data.job.fault_answer_by) })}`
            : ""}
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

      {producer ? <InspectionOnJob inspection={data.job?.inspection} /> : null}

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
      {answering && answer && data.job ? <FaultDrawer job={data.job} runId={runId} rows={rows} onClose={() => setAnswering(false)} /> : null}
      {reporting && report ? (
        <ReportFailedDrawer runId={runId} report={report} onClose={() => setReporting(false)} />
      ) : null}
    </div>
  )
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })

/** The hour matters: an answer after it is refused. */
const moment = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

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

const Photos = ({ urls }: { urls: string[] }) => {
  const { t } = useTranslation()
  if (!urls.length) return null
  return (
    <div className="mt-1 flex flex-wrap gap-2">
      {urls.map((url, i) => (
        <a key={url} href={url} target="_blank" rel="noreferrer">
          <img
            src={url}
            alt={t("partner.workOrders.quality.photo", { n: i + 1 })}
            className="shadow-borders-base size-14 rounded-md object-cover"
          />
        </a>
      ))}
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
        {row.fabrics?.length ? (
          <Text size="small" className="break-words">
            {t("partner.workOrders.quality.fabrics.only", { names: row.fabrics.join(", ") })}
          </Text>
        ) : null}
        {row.text ? (
          <Text size="small" className="text-ui-fg-subtle whitespace-pre-line break-words">
            {row.text}
          </Text>
        ) : null}
        <Photos urls={row.photos} />
        {row.fault?.answer ? (
          <Text size="small" className="break-words">
            {t(`partner.workOrders.quality.fault.said.${row.fault.answer}`)}
            {row.fault.note ? <span className="text-ui-fg-subtle"> {row.fault.note}</span> : null}
          </Text>
        ) : null}
        {row.fault?.decision ? (
          <Text size="small" className="break-words">
            {t(`partner.workOrders.quality.fault.decided.${row.fault.decision}`)}
            {row.fault.reason ? <span className="text-ui-fg-subtle"> {row.fault.reason}</span> : null}
          </Text>
        ) : null}
      </div>
      <Badge size="2xsmall" color={row.color} className="shrink-0">
        {t(`partner.workOrders.quality.state.${row.state}`)}
      </Badge>
    </div>
  )
}

/** The maker's answer about a sample that did not pass. What each answer leads to is said before they send it. */
const FaultDrawer = ({
  job,
  runId,
  rows,
  onClose,
}: {
  job: NonNullable<RunQuality["job"]>
  runId: string
  rows: QualityRow[]
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const [mine, setMine] = useState<"yes" | "no" | "">("")
  const [note, setNote] = useState("")
  const { mutateAsync, isPending } = useFaultReply(job.id, runId)
  // The server's rule: after the last try the work is not made again.
  const last = job.reworks_used >= job.reworks_allowed
  const failed = rows.find((r) => r.state === "asked_maker")
  // Only some fabrics are not right: after the last try, or when the producer wants it so, those are not paid.
  const some = !!failed?.fabrics?.length && failed.fabrics.length < (job.fabrics?.length ?? 0)
  const unpaid = some && (last || failed?.remedy === "credit")

  const send = async () => {
    try {
      await mutateAsync({ my_mistake: mine === "yes", ...(note.trim() ? { note: note.trim() } : {}) })
      toast.success(t(mine === "yes" ? (unpaid ? "partner.workOrders.quality.fabrics.sentUnpaid" : last ? "partner.workOrders.quality.fault.sentLast" : "partner.workOrders.quality.fault.sentMine") : "partner.workOrders.quality.fault.sentNotMine"))
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && !isPending && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t("partner.workOrders.quality.fault.title")}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {t("partner.workOrders.quality.fault.text")}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          {failed ? (
            <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
              <Text size="small" weight="plus">
                {t("partner.workOrders.quality.fault.theySaid")}
              </Text>
              {failed.fabrics?.length ? (
                <Text size="small" className="break-words">
                  {t("partner.workOrders.quality.fabrics.only", { names: failed.fabrics.join(", ") })}
                </Text>
              ) : null}
              <Text size="small" className="text-ui-fg-subtle whitespace-pre-line break-words">
                {failed.text}
              </Text>
              <Photos urls={failed.photos} />
            </div>
          ) : null}
          <RadioGroup value={mine} onValueChange={(v) => setMine(v as "yes" | "no")} aria-label={t("partner.workOrders.quality.fault.title")}>
            <RadioGroup.ChoiceBox
              value="yes"
              label={t("partner.workOrders.quality.fault.mine")}
              description={t(unpaid ? "partner.workOrders.quality.fabrics.mineUnpaid" : last ? "partner.workOrders.quality.fault.mineLast" : "partner.workOrders.quality.fault.mineText")}
            />
            <RadioGroup.ChoiceBox
              value="no"
              label={t("partner.workOrders.quality.fault.notMine")}
              description={t("partner.workOrders.quality.fault.notMineText")}
            />
          </RadioGroup>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="fault-note">
              {t(mine === "no" ? "partner.workOrders.quality.fault.why" : "partner.workOrders.quality.fault.note")}
            </Label>
            <Textarea id="fault-note" rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" disabled={isPending} onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="small" isLoading={isPending} disabled={!mine || (mine === "no" && !note.trim())} onClick={() => void send()}>
            {t("partner.workOrders.quality.fault.send")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

export const CheckDrawer = ({
  job,
  runId,
  onClose,
}: {
  job: Pick<NonNullable<RunQuality["job"]>, "id" | "reworks_used" | "reworks_allowed" | "is_sample" | "inspection" | "fabrics">
  runId: string
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const [notes, setNotes] = useState("")
  const [sending, setSending] = useState<"passed" | "failed" | null>(null)
  const fabrics = job.fabrics ?? []
  const [wrong, setWrong] = useState<string[]>([])
  const [remedy, setRemedy] = useState<"redo" | "credit">("redo")
  // With every fabric wrong nothing is left to go on with, so they are made again.
  const some = wrong.length > 0 && wrong.length < fabrics.length
  const check = useEstimateJobCheck(job.id)
  // The server's rule: the failure after the last rework returns the money.
  // A sample is asked about first, whatever the count.
  const last = !job.is_sample && job.reworks_used >= job.reworks_allowed

  const send = async (result: "passed" | "failed") => {
    if (result === "failed" && last) {
      const ok = await prompt({
        title: t("partner.workOrders.quality.closeTitle"),
        description: [t("partner.workOrders.quality.closeText"), job.inspection ? t("partner.designs.inspection.keptFee") : null].filter(Boolean).join(" "),
        confirmText: t("partner.workOrders.quality.closeConfirm"),
        cancelText: t("actions.cancel"),
      })
      if (!ok) return
    }
    setSending(result)
    try {
      await check.mutateAsync({
        result,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(result === "failed" && fabrics.length ? { failed_fabric_ids: wrong, failed_remedy: some ? remedy : "redo" } : {}),
      })
      toast.success(
        t(
          result === "passed"
            ? "partner.workOrders.quality.passedToast"
            : job.is_sample
              ? "partner.workOrders.quality.fault.askedToast"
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
          {fabrics.length ? (
            <div className="mb-4 flex flex-col gap-y-3">
              <div>
                <Text size="small" leading="compact" weight="plus">
                  {t("partner.workOrders.quality.fabrics.which")}
                </Text>
                <Text size="small" className="text-ui-fg-subtle">
                  {t("partner.workOrders.quality.fabrics.whichHint")}
                </Text>
              </div>
              {fabrics.map((f) => {
                const key = f.inventory_item_id ?? f.name
                return (
                  <div key={key} className="flex items-center gap-x-3">
                    <Checkbox
                      id={`wrong-${key}`}
                      checked={wrong.includes(key)}
                      onCheckedChange={(v) => setWrong((now) => (v === true ? [...now, key] : now.filter((x) => x !== key)))}
                    />
                    <Label size="small" htmlFor={`wrong-${key}`} className="min-w-0 break-words">
                      {f.name}
                    </Label>
                  </div>
                )
              })}
              {some ? (
                <RadioGroup value={remedy} onValueChange={(v) => setRemedy(v as "redo" | "credit")} aria-label={t("partner.workOrders.quality.fabrics.remedy")}>
                  {(["redo", "credit"] as const).map((r) => (
                    <RadioGroup.ChoiceBox
                      key={r}
                      value={r}
                      label={t(`partner.workOrders.quality.fabrics.${r}.title`)}
                      description={t(`partner.workOrders.quality.fabrics.${r}.text`)}
                    />
                  ))}
                </RadioGroup>
              ) : null}
            </div>
          ) : null}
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
            {job.is_sample
              ? t("partner.workOrders.quality.fault.checkHint")
              : last
              ? t("partner.workOrders.quality.lastHint")
              : t("partner.workOrders.quality.reworkHint", { n: job.reworks_used + 1, max: job.reworks_allowed })}
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button
            size="small"
            variant={last ? "danger" : "secondary"}
            disabled={!notes.trim() || !!sending || (fabrics.length > 0 && !wrong.length)}
            isLoading={sending === "failed"}
            onClick={() => void send("failed")}
          >
            {t(job.is_sample ? "partner.workOrders.quality.fault.notRight" : last ? "partner.workOrders.quality.closeConfirm" : "partner.workOrders.quality.askRework")}
          </Button>
          <Button size="small" disabled={!!sending || wrong.length > 0} isLoading={sending === "passed"} onClick={() => void send("passed")}>
            {t("partner.workOrders.quality.pass")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
