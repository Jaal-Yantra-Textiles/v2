import { Button, Drawer, Input, Label, Text, Textarea, toast } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { useStageReceive, useStageReceiveMaterial, type StageTransfer } from "../../hooks/api/partner-run-stages"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { countProblem, shortBy } from "../../lib/stage-count"

/**
 * Counting in what reached the workshop: pieces from the earlier maker, or
 * material the producer lent. Everything arrived by default; when less did, it
 * says what happens to the rest before anything is recorded. Counted once.
 */
export const CountInDrawer = ({
  kind,
  runId,
  transfer,
  onClose,
}: {
  kind: "pieces" | "material"
  runId: string
  transfer: StageTransfer
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const [count, setCount] = useState(String(transfer.quantity))
  const [notes, setNotes] = useState("")
  const pieces = useStageReceive(runId)
  const material = useStageReceiveMaterial(runId)
  const isPending = pieces.isPending || material.isPending
  const whole = kind === "pieces"
  const problem = countProblem(count, transfer.quantity, whole)
  const missing = problem ? 0 : shortBy(Number(count), transfer.quantity)

  const save = async () => {
    const body = {
      transfer_id: transfer.id,
      received_quantity: Number(count),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    }
    try {
      if (whole) {
        const out = await pieces.mutateAsync(body)
        toast.success(
          t(
            out.release?.result === "dispatched"
              ? "partner.workOrders.countIn.piecesDoneStart"
              : "partner.workOrders.countIn.piecesDone"
          )
        )
      } else {
        await material.mutateAsync(body)
        toast.success(t("partner.workOrders.countIn.materialDone"))
      }
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t(`partner.workOrders.countIn.${kind}Title`)}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {t(`partner.workOrders.countIn.${kind}Text`, { sent: transfer.quantity })}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="count-in">
              {t(`partner.workOrders.countIn.${kind}Label`)}
            </Label>
            <Input
              id="count-in"
              type="number"
              inputMode="decimal"
              min={0}
              max={transfer.quantity}
              step={whole ? 1 : "any"}
              value={count}
              aria-invalid={!!problem}
              onChange={(e) => setCount(e.target.value)}
            />
            {problem ? (
              <Text size="small" className="text-ui-fg-error">
                {t(whole ? "partner.workOrders.countIn.wholeError" : "partner.workOrders.countIn.error", {
                  max: transfer.quantity,
                })}
              </Text>
            ) : null}
          </div>
          {missing > 0 ? (
            <div className="bg-ui-bg-subtle rounded-lg px-4 py-3" role="status">
              <Text size="small">{t(`partner.workOrders.countIn.${kind}Short`, { missing })}</Text>
            </div>
          ) : null}
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="count-in-notes">
              {t(missing > 0 ? "partner.workOrders.countIn.whatHappened" : "partner.workOrders.countIn.notes")}
            </Label>
            <Textarea
              id="count-in-notes"
              rows={3}
              maxLength={1000}
              value={notes}
              placeholder={t("partner.workOrders.countIn.notesPlaceholder")}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <Text size="small" className="text-ui-fg-subtle">
            {t("partner.workOrders.countIn.once")}
          </Text>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="small" disabled={!!problem} isLoading={isPending} onClick={() => void save()}>
            {t("partner.workOrders.countIn.confirm")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
