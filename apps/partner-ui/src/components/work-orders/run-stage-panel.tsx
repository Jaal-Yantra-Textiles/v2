import { Badge, Button, Checkbox, Drawer, Input, Label, Select, Text, Textarea, clx, toast } from "@medusajs/ui"
import { useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { PartnerDesignInventoryItem } from "../../hooks/api/partner-design-inventory"
import {
  RunStage,
  StageTransfer,
  useMaterialHandoff,
  useRunStage,
  useStageHandover,
} from "../../hooks/api/partner-run-stages"
import { carrierLabel } from "../../lib/carrier-label"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { receiptNote, shortBy } from "../../lib/stage-count"
import { CountInDrawer } from "./count-in-drawer"

/**
 * #2935 — one stage of a producer's job (stitching, then embroidery).
 *
 * Shown to the producer on the design's production plan, and to the maker on
 * their run. Says what the stage is waiting for, tracks the pieces coming in
 * and going on (with the courier's AWB), and offers the next step:
 *   · the maker (or producer) sends the finished pieces to the next maker;
 *   · the next maker (or producer) confirms they arrived — that starts the job;
 *   · the producer lends this design's material to the maker.
 */

// Radix throws on a `<Select.Item value="">`; "none" stands for "no courier".
const NO_CARRIER = "none"
const CARRIERS = [
  { value: NO_CARRIER, label: "No courier (hand delivery)" },
  { value: "delhivery", label: "Delhivery" },
  { value: "shiprocket", label: "Shiprocket" },
] as const
const carrierValue = (v: string) => (!v || v === NO_CARRIER ? undefined : v)

const STATUS: Record<StageTransfer["status"], { label: string; color: "grey" | "blue" | "green" | "red" }> = {
  draft: { label: "Not sent yet", color: "grey" },
  in_transit: { label: "On the way", color: "blue" },
  delivered: { label: "Received", color: "green" },
  cancelled: { label: "Cancelled", color: "red" },
}

const WAIT: Record<string, string> = {
  not_finished: "Waiting for the earlier stage to finish",
  not_received: "Waiting for the pieces from the earlier stage to arrive",
  cancelled: "The earlier stage was cancelled. Contact JYT support",
  missing: "The earlier stage is missing. Contact JYT support",
}

const isLive = (t: StageTransfer) => t.status === "draft" || t.status === "in_transit"

/** Less arrived than was sent: how much, and what the workshop wrote about it. */
const ShortLine = ({ t: x }: { t: StageTransfer }) => {
  const { t } = useTranslation()
  const missing = x.status === "delivered" && x.received_quantity != null ? shortBy(x.received_quantity, x.quantity) : 0
  if (!missing) return null
  const note = receiptNote(x.notes)
  return (
    <Text size="xsmall" className="text-ui-fg-error">
      {t("partner.workOrders.stage.short", { missing, sent: x.quantity })}
      {note ? `: ${note}` : ""}
    </Text>
  )
}

/** The courier is asked for and JYT has not booked it yet: not "no courier". */
export const stageTransferWaitsForJyt = (t: Pick<StageTransfer, "carrier_state" | "shipment">): boolean =>
  t.carrier_state === "waiting_confirm" || String(t.shipment?.status ?? "").toLowerCase() === "booking_pending"

const TransferLine = ({ t, label, action }: { t: StageTransfer; label: string; action?: React.ReactNode }) => {
  const { t: say } = useTranslation()
  return (
  <div className="flex flex-wrap items-center justify-between gap-2 py-1">
    <div className="flex flex-col">
      <div className="flex items-center gap-x-2">
        <Text size="small">
          {label}: {t.received_quantity ?? t.quantity}
        </Text>
        <Badge size="2xsmall" color={STATUS[t.status].color}>
          {STATUS[t.status].label}
        </Badge>
      </div>
      {t.shipment?.awb ? (
        <Text size="xsmall" className="text-ui-fg-subtle">
          {carrierLabel(t.shipment.carrier)} · AWB {t.shipment.awb}
          {t.shipment.tracking_url && (
            <>
              {" · "}
              <a href={t.shipment.tracking_url} target="_blank" rel="noreferrer" className="text-ui-fg-interactive">
                Track
              </a>
            </>
          )}
        </Text>
      ) : (
        t.status !== "cancelled" && (
          <Text size="xsmall" className="text-ui-fg-subtle">
            {stageTransferWaitsForJyt(t)
              ? [carrierLabel(t.shipment?.carrier), say("partner.workOrders.indiaPost.waiting")].filter(Boolean).join(" · ")
              : "No courier booked"}
          </Text>
        )
      )}
      <ShortLine t={t} />
    </div>
    {action}
  </div>
  )
}

const CarrierSelect = ({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) => {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-y-2">
      <Label size="small" weight="plus" htmlFor={id}>
        {t("partner.workOrders.stage.courier")}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <Select.Trigger id={id}>
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          {CARRIERS.map((c) => (
            <Select.Item key={c.value} value={c.value}>
              {c.label}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </div>
  )
}

/** Both sends are the same drawer: a few fields, Cancel and one action. */
const SideForm = ({
  title,
  text,
  action,
  disabled,
  isPending,
  onSend,
  onClose,
  children,
}: {
  title: string
  text: string
  action: string
  disabled?: boolean
  isPending: boolean
  onSend: () => void
  onClose: () => void
  children: ReactNode
}) => {
  const { t } = useTranslation()
  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{title}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">{text}</Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-1 flex-col gap-y-6 overflow-y-auto">{children}</Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="small" disabled={disabled} isLoading={isPending} onClick={onSend}>
            {action}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

const SendPiecesDrawer = ({ stage, onClose }: { stage: RunStage; onClose: () => void }) => {
  const { t } = useTranslation()
  const [carrier, setCarrier] = useState<string>(NO_CARRIER)
  const [weight, setWeight] = useState("")
  const [notes, setNotes] = useState("")
  const next = stage.next_stages[0]
  const { mutateAsync, isPending } = useStageHandover(stage.run_id)
  const send = async () => {
    try {
      const r = await mutateAsync({
        to_run_id: next?.run_id,
        carrier: carrierValue(carrier),
        weight_grams: weight ? Number(weight) : undefined,
        notes: notes.trim() || undefined,
      })
      toast.success(r.handover?.awb ? `Courier booked · AWB ${r.handover.awb}` : "Recorded: pieces sent")
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }
  return (
    <SideForm
      title={t("partner.workOrders.stage.sendPiecesTitle", {
        name: next?.maker.name ?? t("partner.workOrders.stage.nextMaker"),
      })}
      text={t("partner.workOrders.stage.sendPiecesText")}
      action={t("partner.workOrders.stage.sendPieces")}
      isPending={isPending}
      onSend={() => void send()}
      onClose={onClose}
    >
      <CarrierSelect id="pieces-courier" value={carrier} onChange={setCarrier} />
      {carrierValue(carrier) ? (
        <div className="flex flex-col gap-y-2">
          <Label size="small" weight="plus" htmlFor="pieces-weight">
            {t("partner.workOrders.stage.weight")}
          </Label>
          <Input
            id="pieces-weight"
            type="number"
            min={1}
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            placeholder="500"
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-y-2">
        <Label size="small" weight="plus" htmlFor="pieces-note">
          {t("partner.workOrders.stage.noteNext")}
        </Label>
        <Textarea id="pieces-note" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
    </SideForm>
  )
}

const LendMaterialDrawer = ({
  designId,
  runId,
  materials,
  onClose,
}: {
  designId: string
  runId: string
  materials: PartnerDesignInventoryItem[]
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const [itemId, setItemId] = useState(materials[0]?.inventory_item_id ?? "")
  const [qty, setQty] = useState("")
  const [carrier, setCarrier] = useState<string>(NO_CARRIER)
  const [leftovers, setLeftovers] = useState(true)
  const { mutateAsync, isPending } = useMaterialHandoff(designId)
  const quantity = Number(qty)
  const send = async () => {
    try {
      const r = await mutateAsync({
        run_id: runId,
        inventory_item_id: itemId,
        quantity,
        carrier: carrierValue(carrier),
        return_leftovers: leftovers,
      })
      if (r.courier_error) toast.warning(`Material recorded, but the courier was not booked: ${r.courier_error}`)
      else toast.success(r.courier?.awb ? `Courier booked · AWB ${r.courier.awb}` : "Recorded: material sent")
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }
  return (
    <SideForm
      title={t("partner.workOrders.stage.sendMaterialTitle")}
      text={t("partner.workOrders.stage.sendMaterialText")}
      action={t("partner.workOrders.stage.sendMaterial")}
      disabled={!itemId || !(quantity > 0)}
      isPending={isPending}
      onSend={() => void send()}
      onClose={onClose}
    >
      <div className="flex flex-col gap-y-2">
        <Label size="small" weight="plus" htmlFor="lend-material">
          {t("partner.workOrders.stage.material")}
        </Label>
        <Select value={itemId} onValueChange={setItemId}>
          <Select.Trigger id="lend-material">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {materials.map((m) => (
              <Select.Item key={m.inventory_item_id} value={m.inventory_item_id}>
                {m.inventory_item?.title ?? m.inventory_item?.sku ?? m.inventory_item_id}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </div>
      <div className="flex flex-col gap-y-2">
        <Label size="small" weight="plus" htmlFor="lend-quantity">
          {t("partner.workOrders.stage.quantity")}
        </Label>
        <Input
          id="lend-quantity"
          type="number"
          min={0}
          step="any"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
      </div>
      <CarrierSelect id="lend-courier" value={carrier} onChange={setCarrier} />
      <div className="flex items-center gap-x-2">
        <Checkbox id={`leftovers-${runId}`} checked={leftovers} onCheckedChange={(v) => setLeftovers(v === true)} />
        <Label htmlFor={`leftovers-${runId}`} size="small">
          {t("partner.workOrders.stage.leftovers")}
        </Label>
      </div>
    </SideForm>
  )
}

export const RunStagePanel = ({
  runId,
  designId,
  materials,
  className,
}: {
  runId: string
  /** With `materials`: lets the producer lend this design's material. */
  designId?: string
  materials?: PartnerDesignInventoryItem[]
  /** The panel draws nothing when it has nothing to say, so its padding is passed in, not wrapped around it. */
  className?: string
}) => {
  const { stage, isPending } = useRunStage(runId)
  const { t } = useTranslation()
  const [open, setOpen] = useState<"send" | "lend" | null>(null)
  const [counting, setCounting] = useState<{ kind: "pieces" | "material"; transfer: StageTransfer } | null>(null)

  if (isPending || !stage) return null

  const canSend =
    stage.next_stages.length > 0 && ["in_progress", "completed"].includes(stage.status) && !stage.outgoing.some(isLive)
  const canLend =
    stage.viewer_role === "producer" &&
    !!designId &&
    !!materials?.length &&
    ["approved", "sent_to_partner", "in_progress"].includes(stage.status)

  const hasAnything =
    stage.waiting ||
    stage.incoming.length ||
    stage.outgoing.length ||
    stage.materials_incoming.length ||
    stage.next_stages.length ||
    canLend
  if (!hasAnything) return null

  return (
    <div className={clx("flex flex-col gap-y-1", className)}>
      {stage.waiting &&
        stage.waiting_on.map((w) => (
          <Text key={w.run_id} size="xsmall" className="text-ui-fg-subtle">
            ⏳ {WAIT[w.reason] ?? stage.waiting_reason}
          </Text>
        ))}

      {stage.materials_incoming.map((x) => (
        <TransferLine
          key={x.id}
          t={x}
          label="Material"
          action={
            isLive(x) && (
              <Button size="small" variant="secondary" onClick={() => setCounting({ kind: "material", transfer: x })}>
                {t("partner.workOrders.countIn.confirm")}
              </Button>
            )
          }
        />
      ))}

      {stage.incoming.map((x) => (
        <TransferLine
          key={x.id}
          t={x}
          label="Pieces coming in"
          action={
            isLive(x) && (
              <Button size="small" variant="secondary" onClick={() => setCounting({ kind: "pieces", transfer: x })}>
                {t("partner.workOrders.countIn.confirm")}
              </Button>
            )
          }
        />
      ))}

      {stage.outgoing.map((x) => (
        <TransferLine
          key={x.id}
          t={x}
          label={`Pieces sent to ${stage.next_stages[0]?.maker.name ?? "the next stage"}`}
        />
      ))}

      {(canSend || canLend) && (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {canLend && (
            <Button size="small" variant="secondary" onClick={() => setOpen("lend")}>
              {t("partner.workOrders.stage.sendMaterial")}
            </Button>
          )}
          {canSend && (
            <Button size="small" onClick={() => setOpen("send")}>
              {t("partner.workOrders.stage.sendPieces")}
            </Button>
          )}
        </div>
      )}

      {open === "send" ? <SendPiecesDrawer stage={stage} onClose={() => setOpen(null)} /> : null}
      {open === "lend" && designId && materials ? (
        <LendMaterialDrawer designId={designId} runId={runId} materials={materials} onClose={() => setOpen(null)} />
      ) : null}
      {counting ? (
        <CountInDrawer
          kind={counting.kind}
          runId={runId}
          transfer={counting.transfer}
          onClose={() => setCounting(null)}
        />
      ) : null}
    </div>
  )
}
