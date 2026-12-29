import { Button, Drawer, Label, RadioGroup, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { useDeclinePartnerProductionRun, type DeclineReason } from "../../hooks/api/partner-production-runs"
import { extractErrorMessage } from "../../lib/extract-error-message"

const REASONS: DeclineReason[] = ["capacity", "materials_unavailable", "scheduling_conflict", "other"]

/**
 * The maker turns down a job they have not taken on yet. Final (the job leaves
 * their list), so it says so on the form and asks once more. The server tells
 * the producer, or JYT for a job JYT sent.
 */
export const DeclineRunDrawer = ({
  runId,
  fromProducer,
  onClose,
  onDeclined,
}: {
  runId: string
  /** The job came from a producer's accepted estimate, not from JYT. */
  fromProducer: boolean
  onClose: () => void
  onDeclined: () => void
}) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const [reason, setReason] = useState<DeclineReason | null>(null)
  const [notes, setNotes] = useState("")
  const decline = useDeclinePartnerProductionRun(runId)
  const needsNote = reason === "other" && !notes.trim()

  const send = async () => {
    if (!reason) return
    const ok = await prompt({
      title: t("partner.workOrders.decline.confirmTitle"),
      description: t("partner.workOrders.decline.final"),
      confirmText: t("partner.workOrders.decline.confirm"),
      cancelText: t("partner.workOrders.decline.keep"),
      variant: "danger",
    })
    if (!ok) return
    try {
      await decline.mutateAsync({ reason, ...(notes.trim() ? { notes: notes.trim() } : {}) })
      toast.success(t("partner.workOrders.decline.done"))
      onDeclined()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t("partner.workOrders.decline.title")}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {t(fromProducer ? "partner.workOrders.decline.textProducer" : "partner.workOrders.decline.textJyt")}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <div className="flex flex-col gap-y-3">
            <Label size="small" weight="plus" id="decline-reason">
              {t("partner.workOrders.decline.reason")}
            </Label>
            <RadioGroup
              aria-labelledby="decline-reason"
              value={reason ?? ""}
              onValueChange={(v) => setReason(v as DeclineReason)}
            >
              {REASONS.map((r) => (
                <div key={r} className="flex items-center gap-x-3">
                  <RadioGroup.Item id={`decline-${r}`} value={r} />
                  <Label size="small" htmlFor={`decline-${r}`}>
                    {t(`partner.workOrders.decline.reasons.${r}`)}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="decline-notes">
              {t(reason === "other" ? "partner.workOrders.decline.notesNeeded" : "partner.workOrders.decline.notes")}
            </Label>
            <Textarea id="decline-notes" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <Text size="small" className="text-ui-fg-error">
            {t("partner.workOrders.decline.final")}
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("partner.workOrders.decline.keep")}
          </Button>
          <Button
            size="small"
            variant="danger"
            disabled={!reason || needsNote}
            isLoading={decline.isPending}
            onClick={() => void send()}
          >
            {t("partner.workOrders.decline.confirm")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
