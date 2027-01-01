import { Badge, Button, Drawer, Heading, Input, Label, Select, Switch, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { ListSkeleton } from "../common/skeleton"
import { ParcelLine } from "./parcel-line"
import {
  useCancelGoodsTransfer,
  usePartnerGoodsTransfers,
  useReceiveGoodsTransfer,
  type GoodsTransfer,
} from "../../hooks/api/partner-goods-transfers"
import { useRunDelivery, useUpdateRunDelivery, type RunSendTo } from "../../hooks/api/partner-run-delivery"
import { carrierLabel } from "../../lib/carrier-label"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { canCancelTransfer, canReceiveTransfer, isStageHandover, receivedCount } from "../../lib/goods-transfer-view"

/**
 * The producer's side of the maker's finished pieces: where they go, whether
 * they are insured on the way, and counting them in. `makerRunId` is the
 * maker's run; the server lets only its producer do any of this.
 */

const NONE = "none"

const STATUS_COLOR = { draft: "grey", in_transit: "blue", delivered: "green", cancelled: "red" } as const

const placeName = (l: { id: string; name: string | null; city: string | null }) =>
  [l.name ?? l.id, l.city].filter(Boolean).join(", ")

const ownLocations = (s: RunSendTo) =>
  s.your_locations ?? s.your_location_ids.map((id) => ({ id, name: null, city: null }))

/** JYT set it: shown, not theirs to change. */
const setByJyt = (s: RunSendTo) =>
  s.set_by === "jyt" ||
  s.send_to_kind === "customer" ||
  (!!s.send_to_location_id && !s.your_location_ids.includes(s.send_to_location_id))

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div className="grid grid-cols-2 items-center gap-x-4">
    <Text size="small" leading="compact" weight="plus">
      {label}
    </Text>
    <Text size="small" leading="compact" className="text-ui-fg-subtle">
      {value}
    </Text>
  </div>
)

export const EstimateJobPieces = ({ makerRunId, cancelled }: { makerRunId: string; cancelled?: boolean }) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const delivery = useRunDelivery(makerRunId)
  const transfersQuery = usePartnerGoodsTransfers(makerRunId)
  const [editing, setEditing] = useState(false)
  const [receiving, setReceiving] = useState<GoodsTransfer | null>(null)
  const cancel = useCancelGoodsTransfer(makerRunId, {
    onSuccess: () => toast.success(t("partner.workOrders.pieces.cancelled")),
    onError: (e) => toast.error(extractErrorMessage(e)),
  })

  if (delivery.isPending || transfersQuery.isPending) {
    return <ListSkeleton rows={2} />
  }

  if (delivery.isError || transfersQuery.isError || !delivery.data) {
    return (
      <div className="flex items-center justify-between gap-x-4 px-6 py-4">
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.workOrders.pieces.loadError")}
        </Text>
        <Button
          size="small"
          variant="secondary"
          onClick={() => {
            void delivery.refetch()
            void transfersQuery.refetch()
          }}
        >
          {t("partner.workOrders.pieces.retry")}
        </Button>
      </div>
    )
  }

  const { sendTo, insurance } = delivery.data
  const mine = ownLocations(sendTo)
  // Hops to the next maker are the stage panel's.
  const transfers = (transfersQuery.data?.goods_transfers ?? []).filter((x) => !isStageHandover(x))
  const chosen = mine.find((l) => l.id === sendTo.send_to_location_id)
  const where =
    sendTo.send_to_kind === "customer"
      ? t("partner.workOrders.pieces.toCustomer")
      : chosen
        ? placeName(chosen)
        : sendTo.send_to_location_id
          ? t("partner.workOrders.pieces.toJyt")
          : t("partner.workOrders.pieces.notSet")

  const onCancel = async (x: GoodsTransfer) => {
    const ok = await prompt({
      title: t("partner.workOrders.pieces.cancelTitle"),
      description: t("partner.workOrders.pieces.cancelText", { count: x.quantity }),
      confirmText: t("partner.workOrders.pieces.cancelConfirm"),
      cancelText: t("partner.workOrders.pieces.keep"),
    })
    if (ok) cancel.mutate(x.id)
  }

  return (
    <div className="flex flex-col gap-y-4 px-6 py-4">
      <div className="flex items-center justify-between gap-x-4">
        <Heading level="h3">{t("partner.workOrders.pieces.heading")}</Heading>
        {cancelled ? null : (
          <Button size="small" variant="secondary" onClick={() => setEditing(true)}>
            {t("partner.workOrders.pieces.edit")}
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-y-2">
        <Fact label={t("partner.workOrders.pieces.goesTo")} value={where} />
        {setByJyt(sendTo) ? (
          <Text size="small" className="text-ui-fg-subtle" data-testid="set-by-jyt">
            {t("partner.workOrders.pieces.lockedByJyt")}
          </Text>
        ) : null}
        <Fact
          label={t("partner.workOrders.pieces.insurance")}
          value={insurance.insure_in_transit ? t("partner.workOrders.pieces.on") : t("partner.workOrders.pieces.off")}
        />
      </div>

      {transfers.length === 0 ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.workOrders.pieces.empty")}
        </Text>
      ) : (
        <div className="flex flex-col gap-y-3">
          {transfers.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center justify-between gap-2" data-testid={`transfer-${x.id}`}>
              <div className="flex min-w-0 flex-col">
                <div className="flex items-center gap-x-2">
                  <Text size="small" leading="compact" weight="plus">
                    {t("partner.workOrders.pieces.count", { count: receivedCount(x) })}
                  </Text>
                  <Badge size="2xsmall" color={STATUS_COLOR[x.status]}>
                    {t(`partner.workOrders.pieces.status.${x.status}`)}
                  </Badge>
                </div>
                {x.shipment?.awb ? (
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {[carrierLabel(x.shipment.carrier), x.shipment.awb].filter(Boolean).join(" · ")}
                    {x.shipment.tracking_url ? (
                      <>
                        {" · "}
                        <a
                          href={x.shipment.tracking_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-ui-fg-interactive"
                        >
                          {t("partner.workOrders.pieces.track")}
                        </a>
                      </>
                    ) : null}
                  </Text>
                ) : x.status !== "cancelled" && x.status !== "delivered" ? (
                  // No number yet: say what the parcel waits for, not nothing.
                  <ParcelLine parcel={x.parcel} />
                ) : null}
                {x.status === "delivered" && receivedCount(x) < x.quantity ? (
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {t("partner.workOrders.pieces.short", { count: x.quantity - receivedCount(x) })}
                  </Text>
                ) : null}
              </div>
              <div className="flex items-center gap-x-2">
                {canCancelTransfer(x) ? (
                  <Button size="small" variant="transparent" disabled={cancel.isPending} onClick={() => void onCancel(x)}>
                    {t("partner.workOrders.pieces.cancel")}
                  </Button>
                ) : null}
                {canReceiveTransfer(x, sendTo.your_location_ids) ? (
                  <Button size="small" variant="secondary" onClick={() => setReceiving(x)}>
                    {t("partner.workOrders.pieces.receive")}
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing ? (
        <DeliveryDrawer
          makerRunId={makerRunId}
          sendTo={sendTo}
          insured={insurance.insure_in_transit}
          onClose={() => setEditing(false)}
        />
      ) : null}
      {receiving ? (
        <ReceiveDrawer
          makerRunId={makerRunId}
          transfer={receiving}
          place={mine.find((l) => l.id === receiving.to_location_id)?.name ?? t("partner.workOrders.pieces.yourWarehouse")}
          onClose={() => setReceiving(null)}
        />
      ) : null}
    </div>
  )
}

const DeliveryDrawer = ({
  makerRunId,
  sendTo,
  insured,
  onClose,
}: {
  makerRunId: string
  sendTo: RunSendTo
  insured: boolean
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const locked = setByJyt(sendTo)
  const [place, setPlace] = useState(sendTo.send_to_location_id ?? NONE)
  const [insure, setInsure] = useState(insured)
  const save = useUpdateRunDelivery(makerRunId)
  const mine = ownLocations(sendTo)
  const placeChanged = !locked && place !== (sendTo.send_to_location_id ?? NONE)
  const insureChanged = insure !== insured

  const onSave = async () => {
    try {
      await save.mutateAsync({
        ...(placeChanged ? { location_id: place === NONE ? null : place } : {}),
        ...(insureChanged ? { insure_in_transit: insure } : {}),
      })
      toast.success(t("partner.workOrders.pieces.saved"))
      onClose()
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{t("partner.workOrders.pieces.drawerTitle")}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="pieces-place">
              {t("partner.workOrders.pieces.goesTo")}
            </Label>
            {locked ? (
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.workOrders.pieces.lockedByJyt")}
              </Text>
            ) : mine.length === 0 ? (
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.workOrders.pieces.noWarehouse")}
              </Text>
            ) : (
              <Select value={place} onValueChange={setPlace}>
                <Select.Trigger id="pieces-place">
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  <Select.Item value={NONE}>{t("partner.workOrders.pieces.notSet")}</Select.Item>
                  {mine.map((l) => (
                    <Select.Item key={l.id} value={l.id}>
                      {placeName(l)}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            )}
          </div>
          <div className="flex items-start justify-between gap-x-6">
            <div className="flex flex-col gap-y-1">
              <Label size="small" weight="plus" htmlFor="pieces-insure">
                {t("partner.workOrders.pieces.insureLabel")}
              </Label>
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.workOrders.pieces.insureHint")}
              </Text>
            </div>
            <Switch id="pieces-insure" className="shrink-0" checked={insure} onCheckedChange={setInsure} />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="small" isLoading={save.isPending} disabled={!placeChanged && !insureChanged} onClick={onSave}>
            {t("actions.save")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

const ReceiveDrawer = ({
  makerRunId,
  transfer,
  place,
  onClose,
}: {
  makerRunId: string
  transfer: GoodsTransfer
  place: string
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const [count, setCount] = useState(String(transfer.quantity))
  const [notes, setNotes] = useState("")
  const receive = useReceiveGoodsTransfer(makerRunId)
  const n = count.trim() === "" ? NaN : Number(count)
  const valid = Number.isInteger(n) && n >= 0 && n <= transfer.quantity
  const missing = valid ? transfer.quantity - n : 0

  const onSave = async () => {
    try {
      const { receipt } = await receive.mutateAsync({
        transfer_id: transfer.id,
        received_quantity: n,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      })
      if (receipt.already_received) {
        toast.info(t("partner.workOrders.pieces.alreadyReceived", { count: receipt.received_quantity }))
      } else {
        toast.success(t("partner.workOrders.pieces.received", { count: receipt.received_quantity }))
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
          <Drawer.Title>{t("partner.workOrders.pieces.receiveTitle")}</Drawer.Title>
          <Drawer.Description className="txt-small text-ui-fg-subtle">
            {t("partner.workOrders.pieces.receiveText", { count: transfer.quantity, place })}
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="pieces-count">
              {t("partner.workOrders.pieces.arrived")}
            </Label>
            <Input
              id="pieces-count"
              type="number"
              min={0}
              max={transfer.quantity}
              step={1}
              value={count}
              aria-invalid={!valid}
              onChange={(e) => setCount(e.target.value)}
            />
            {!valid ? (
              <Text size="small" className="text-ui-fg-error">
                {t("partner.workOrders.pieces.countError", { max: transfer.quantity })}
              </Text>
            ) : missing > 0 ? (
              <Text size="small" className="text-ui-fg-subtle">
                {t("partner.workOrders.pieces.missing", { count: missing })}
              </Text>
            ) : null}
          </div>
          <div className="flex flex-col gap-y-2">
            <Label size="small" weight="plus" htmlFor="pieces-notes">
              {t("partner.workOrders.pieces.notes")}
            </Label>
            <Textarea id="pieces-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </Drawer.Body>
        <Drawer.Footer>
          <Button size="small" variant="secondary" onClick={onClose}>
            {t("actions.cancel")}
          </Button>
          <Button size="small" isLoading={receive.isPending} disabled={!valid} onClick={onSave}>
            {t("partner.workOrders.pieces.receiveConfirm")}
          </Button>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}
