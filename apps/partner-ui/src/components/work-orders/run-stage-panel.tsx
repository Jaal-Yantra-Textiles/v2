import { Badge, Button, Checkbox, Input, Label, Select, Text, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"

import { PartnerDesignInventoryItem } from "../../hooks/api/partner-design-inventory"
import {
  RunStage,
  StageTransfer,
  useMaterialHandoff,
  useRunStage,
  useStageHandover,
  useStageReceive,
  useStageReceiveMaterial,
} from "../../hooks/api/partner-run-stages"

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

const TransferLine = ({
  t,
  label,
  action,
}: {
  t: StageTransfer
  label: string
  action?: React.ReactNode
}) => (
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
          {t.shipment.carrier} · AWB {t.shipment.awb}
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
            No courier booked
          </Text>
        )
      )}
    </div>
    {action}
  </div>
)

const CarrierSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <Select value={value} onValueChange={onChange}>
    <Select.Trigger>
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
)

const SendPiecesForm = ({ stage, onDone }: { stage: RunStage; onDone: () => void }) => {
  const [carrier, setCarrier] = useState<string>(NO_CARRIER)
  const [weight, setWeight] = useState("")
  const [notes, setNotes] = useState("")
  const next = stage.next_stages[0]
  const { mutateAsync, isPending } = useStageHandover(stage.run_id)
  const send = async () => {
    await mutateAsync(
      {
        to_run_id: next?.run_id,
        carrier: carrierValue(carrier),
        weight_grams: weight ? Number(weight) : undefined,
        notes: notes.trim() || undefined,
      },
      {
        onSuccess: (r) => {
          toast.success(r.handover?.awb ? `Courier booked · AWB ${r.handover.awb}` : "Recorded: pieces sent")
          onDone()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }
  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-2 rounded-md p-3">
      <Text size="small" weight="plus">
        Send the pieces to {next?.maker.name ?? "the next maker"}
      </Text>
      <Text size="xsmall" className="text-ui-fg-subtle">
        We address it to their workshop. A courier is booked on JYT's account.
      </Text>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Courier</Label>
          <CarrierSelect value={carrier} onChange={setCarrier} />
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Parcel weight (grams)</Label>
          <Input type="number" min={1} value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="500" />
        </div>
      </div>
      <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Note for the next maker (optional)" />
      <div className="flex justify-end gap-x-2">
        <Button size="small" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button size="small" isLoading={isPending} onClick={send}>
          Send pieces
        </Button>
      </div>
    </div>
  )
}

const LendMaterialForm = ({
  designId,
  runId,
  materials,
  onDone,
}: {
  designId: string
  runId: string
  materials: PartnerDesignInventoryItem[]
  onDone: () => void
}) => {
  const [itemId, setItemId] = useState(materials[0]?.inventory_item_id ?? "")
  const [qty, setQty] = useState("")
  const [carrier, setCarrier] = useState<string>(NO_CARRIER)
  const [leftovers, setLeftovers] = useState(true)
  const { mutateAsync, isPending } = useMaterialHandoff(designId)
  const send = async () => {
    const quantity = Number(qty)
    if (!itemId || !(quantity > 0)) return toast.error("Choose a material and how much to send")
    await mutateAsync(
      { run_id: runId, inventory_item_id: itemId, quantity, carrier: carrierValue(carrier), return_leftovers: leftovers },
      {
        onSuccess: (r) => {
          if (r.courier_error) toast.warning(`Material recorded, but the courier was not booked: ${r.courier_error}`)
          else toast.success(r.courier?.awb ? `Courier booked · AWB ${r.courier.awb}` : "Recorded: material sent")
          onDone()
        },
        onError: (e) => toast.error(e.message),
      }
    )
  }
  return (
    <div className="bg-ui-bg-subtle flex flex-col gap-y-2 rounded-md p-3">
      <Text size="small" weight="plus">
        Send material to this maker
      </Text>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Material</Label>
          <Select value={itemId} onValueChange={setItemId}>
            <Select.Trigger>
              <Select.Value placeholder="Choose" />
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
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Quantity</Label>
          <Input type="number" min={0} step="0.1" value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        <div className="flex flex-col gap-y-1">
          <Label size="xsmall">Courier</Label>
          <CarrierSelect value={carrier} onChange={setCarrier} />
        </div>
      </div>
      <div className="flex items-center gap-x-2">
        <Checkbox id={`leftovers-${runId}`} checked={leftovers} onCheckedChange={(v) => setLeftovers(v === true)} />
        <Label htmlFor={`leftovers-${runId}`} size="xsmall">
          Bring back what the maker does not use
        </Label>
      </div>
      <div className="flex justify-end gap-x-2">
        <Button size="small" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button size="small" isLoading={isPending} onClick={send}>
          Send material
        </Button>
      </div>
    </div>
  )
}

export const RunStagePanel = ({
  runId,
  designId,
  materials,
}: {
  runId: string
  /** With `materials`: lets the producer lend this design's material. */
  designId?: string
  materials?: PartnerDesignInventoryItem[]
}) => {
  const { stage, isPending } = useRunStage(runId)
  const receive = useStageReceive(runId)
  const receiveMaterial = useStageReceiveMaterial(runId)
  const prompt = usePrompt()
  const [form, setForm] = useState<"send" | "lend" | null>(null)

  if (isPending || !stage) return null

  const canSend =
    stage.next_stages.length > 0 &&
    ["in_progress", "completed"].includes(stage.status) &&
    !stage.outgoing.some(isLive)
  const canLend =
    stage.viewer_role === "producer" &&
    !!designId &&
    !!materials?.length &&
    ["approved", "sent_to_partner", "in_progress"].includes(stage.status)

  const onReceive = async (t: StageTransfer) => {
    const ok = await prompt({
      title: "Did the pieces arrive?",
      description: `Confirm ${t.quantity} piece${t.quantity === 1 ? "" : "s"} reached the workshop. If the earlier stage is finished, this job starts.`,
      confirmText: "Yes, received",
      cancelText: "Not yet",
    })
    if (!ok) return
    await receive.mutateAsync(
      { transfer_id: t.id },
      {
        onSuccess: (r) =>
          toast.success(r.release?.result === "dispatched" ? "Received. The job can start now" : "Received"),
        onError: (e) => toast.error(e.message),
      }
    )
  }

  const onReceiveMaterial = async (t: StageTransfer) => {
    const ok = await prompt({
      title: "Count the material in?",
      description: `Confirm ${t.quantity} arrived. It moves to the maker's workshop for this job.`,
      confirmText: "Yes, received",
      cancelText: "Not yet",
    })
    if (!ok) return
    await receiveMaterial.mutateAsync(
      { transfer_id: t.id },
      { onSuccess: () => toast.success("Material counted in"), onError: (e) => toast.error(e.message) }
    )
  }

  const hasAnything =
    stage.waiting ||
    stage.incoming.length ||
    stage.outgoing.length ||
    stage.materials_incoming.length ||
    stage.next_stages.length ||
    canLend
  if (!hasAnything) return null

  return (
    <div className="flex flex-col gap-y-1">
      {stage.waiting &&
        stage.waiting_on.map((w) => (
          <Text key={w.run_id} size="xsmall" className="text-ui-fg-subtle">
            ⏳ {WAIT[w.reason] ?? stage.waiting_reason}
          </Text>
        ))}

      {stage.materials_incoming.map((t) => (
        <TransferLine
          key={t.id}
          t={t}
          label="Material"
          action={
            isLive(t) && (
              <Button size="small" variant="secondary" isLoading={receiveMaterial.isPending} onClick={() => onReceiveMaterial(t)}>
                Material received
              </Button>
            )
          }
        />
      ))}

      {stage.incoming.map((t) => (
        <TransferLine
          key={t.id}
          t={t}
          label="Pieces coming in"
          action={
            isLive(t) && (
              <Button size="small" variant="secondary" isLoading={receive.isPending} onClick={() => onReceive(t)}>
                Pieces received
              </Button>
            )
          }
        />
      ))}

      {stage.outgoing.map((t) => (
        <TransferLine
          key={t.id}
          t={t}
          label={`Pieces sent to ${stage.next_stages[0]?.maker.name ?? "the next stage"}`}
        />
      ))}

      {form === "send" && <SendPiecesForm stage={stage} onDone={() => setForm(null)} />}
      {form === "lend" && designId && materials && (
        <LendMaterialForm designId={designId} runId={runId} materials={materials} onDone={() => setForm(null)} />
      )}

      {!form && (canSend || canLend) && (
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {canLend && (
            <Button size="small" variant="secondary" onClick={() => setForm("lend")}>
              Send material
            </Button>
          )}
          {canSend && (
            <Button size="small" onClick={() => setForm("send")}>
              Send pieces to {stage.next_stages[0]?.maker.name ?? "next stage"}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
