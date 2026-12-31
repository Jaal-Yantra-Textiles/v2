import { XMarkMini } from "@medusajs/icons"
import { Button, Drawer, IconButton, Input, Label, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { useReportFailedPieces, type RunQuality } from "../../hooks/api/partner-run-quality"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { copyPickedFiles } from "../../lib/pick-files"
import { failedCountOk } from "../../lib/run-quality"

const MAX_PHOTOS = 10

export const lastDay = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })

/** The producer found bad pieces after passing the work. Open for 7 days; the server keeps the clock. */
export const ReportFailedDrawer = ({
  runId,
  report,
  onClose,
}: {
  runId: string
  report: NonNullable<RunQuality["report"]>
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const input = useRef<HTMLInputElement>(null)
  const [count, setCount] = useState("")
  const [reason, setReason] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])
  const send = useReportFailedPieces(runId)
  const ok = failedCountOk(count, report.pieces_left)
  const ready = ok && reason.trim().length >= 3

  const onPick = async (list: FileList | null) => {
    const picked = await copyPickedFiles(list)
    if (input.current) input.current.value = ""
    setFiles((prev) => [...prev, ...picked].slice(0, MAX_PHOTOS))
  }

  const onSend = async () => {
    const sure = await prompt({
      title: t("partner.workOrders.quality.report.confirmTitle", { count: Number(count) }),
      description: t("partner.workOrders.quality.report.confirmText"),
      confirmText: t("partner.workOrders.quality.report.send"),
      cancelText: t("actions.cancel"),
    })
    if (!sure) return
    try {
      await send.mutateAsync({ quantity: Number(count), reason: reason.trim(), files })
      toast.success(t("partner.workOrders.quality.report.sent"))
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t("partner.workOrders.quality.report.title")}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {t("partner.workOrders.quality.report.until", { date: lastDay(report.until) })}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="failed-count">
              {t("partner.workOrders.quality.report.count")}
            </Label>
            <Input
              id="failed-count"
              type="number"
              inputMode="numeric"
              min={1}
              max={report.pieces_left}
              step={1}
              value={count}
              aria-invalid={!!count && !ok}
              onChange={(e) => setCount(e.target.value)}
            />
            {count && !ok ? (
              <Text size="small" className="text-ui-fg-error">
                {t("partner.workOrders.quality.report.countError", { max: report.pieces_left })}
              </Text>
            ) : null}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="failed-reason">
              {t("partner.workOrders.quality.notesLabel")}
            </Label>
            <Textarea
              id="failed-reason"
              rows={3}
              maxLength={500}
              value={reason}
              placeholder={t("partner.workOrders.quality.notesPlaceholder")}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-y-2">
            <Text size="small" leading="compact" weight="plus">
              {t("partner.workOrders.quality.report.photos")}
            </Text>
            {files.length ? (
              <div className="flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <div key={previews[i]} className="relative">
                    <img
                      src={previews[i]}
                      alt={t("partner.workOrders.quality.photo", { n: i + 1 })}
                      className="shadow-borders-base size-16 rounded-md object-cover"
                    />
                    <IconButton
                      size="2xsmall"
                      className="absolute -right-1.5 -top-1.5"
                      aria-label={t("partner.workOrders.quality.report.removePhoto", { name: f.name })}
                      onClick={() => setFiles((prev) => prev.filter((_, x) => x !== i))}
                    >
                      <XMarkMini />
                    </IconButton>
                  </div>
                ))}
              </div>
            ) : null}
            <input
              ref={input}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void onPick(e.target.files)}
            />
            <Button
              type="button"
              size="small"
              variant="secondary"
              className="w-fit"
              disabled={files.length >= MAX_PHOTOS}
              onClick={() => input.current?.click()}
            >
              {t("partner.workOrders.runPhotos.button")}
            </Button>
          </div>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.workOrders.quality.report.next")}
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="small" disabled={!ready} isLoading={send.isPending} onClick={() => void onSend()}>
            {t("partner.workOrders.quality.report.send")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
