import {
  Badge,
  Button,
  Drawer,
  Heading,
  Input,
  Label,
  Select,
  Text,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { ListSkeleton } from "../common/skeleton"
import { StackedModalProvider } from "../modals/stacked-modal-provider"
import {
  useCancelGoodsTransfer,
  useCreatePartnerGoodsTransfer,
  usePartnerGoodsTransfers,
  type GoodsTransfer,
} from "../../hooks/api/partner-goods-transfers"
import { usePartnerProductionRun } from "../../hooks/api/partner-production-runs"
import { useStockLocations } from "../../hooks/api/stock-locations"
import { extractErrorMessage } from "../../lib/extract-error-message"
import { canCancelTransfer } from "../../lib/goods-transfer-view"
import { EMPTY_PARCEL, isParcelReady, parcelBody } from "../../lib/india-post-parcel"
import {
  runTransferCarriers,
  runTransferNeedsWeight,
  runTransferParcelReady,
} from "../../lib/run-transfer-carriers"
import { CourierBookingNote } from "./courier-booking-note"
import { useIndiaPostPrice } from "../../hooks/api/india-post-price"
import { IndiaPostFields } from "./india-post-fields"

/**
 * #891 — "Move to next location" on a completed production run.
 *
 * The run is where the goods physically are, and finishing one is the moment
 * its output either travels on (to an embroiderer, a QC or packaging warehouse)
 * or parks as stock. Until now the platform assumed finished goods were born at
 * the producing partner's location and stayed there forever, which quietly made
 * the customer leg's ship-from wrong the moment they moved.
 *
 * Only rendered for a completed run: before completion there is no output to
 * move, and offering the action earlier would invite a partner to ship a run
 * they haven't finished.
 */

const REASONS = [
  { value: "finishing", label: "Finishing / embroidery" },
  { value: "qc", label: "Quality check" },
  { value: "packaging", label: "Packaging" },
  { value: "stock", label: "Into stock" },
  { value: "customer", label: "On to the customer" },
  { value: "other", label: "Other" },
] as const

// Mirrors the backend's supported carriers. "No carrier" is a real choice, not
// an empty state: a van run between two of our own locations is a movement
// worth recording even though no carrier is involved.
//
// It carries the sentinel `NO_CARRIER` rather than "" because Radix reserves
// the empty string to mean "cleared, show the placeholder" and THROWS on a
// `<Select.Item value="">` — which took the whole "Move to next location"
// drawer down with a render error the moment it opened. The sentinel never
// leaves this component: `carrierValue()` maps it back to undefined on submit.
const NO_CARRIER = "none"

/** Sentinel/blank → undefined, so the backend still sees "no carrier". */
const carrierValue = (v: string): string | undefined =>
  !v || v === NO_CARRIER ? undefined : v

const STATUS_COLOR: Record<
  GoodsTransfer["status"],
  "grey" | "blue" | "green" | "red"
> = {
  draft: "grey",
  in_transit: "blue",
  delivered: "green",
  cancelled: "red",
}

/** With JYT: not on its way, and not booked. */
const isWaiting = (t: GoodsTransfer) => t.status === "draft" && t.courier_booking?.state === "waiting_confirm"

/** Empty → undefined, else a positive number (a blank must not become 0). */
const positive = (v: string): number | undefined => {
  if (!v.trim()) return undefined
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

type Props = {
  runId: string
  /** Only completed runs have output to move. */
  isCompleted: boolean
}

export const GoodsTransferSection = ({ runId, isCompleted }: Props) => {
  const { t } = useTranslation()
  const prompt = usePrompt()
  const [open, setOpen] = useState(false)
  const [toLocationId, setToLocationId] = useState("")
  const [reason, setReason] = useState<GoodsTransfer["reason"]>("stock")
  const [carrier, setCarrier] = useState<string>(NO_CARRIER)
  const [quantity, setQuantity] = useState("")
  const [weight, setWeight] = useState("")
  const [notes, setNotes] = useState("")
  const [parcel, setParcel] = useState(EMPTY_PARCEL)

  const { data, isLoading } = usePartnerGoodsTransfers(runId, {
    enabled: isCompleted,
  })
  const transfers = data?.goods_transfers || []
  const indiaPostOffer = data?.india_post ?? null
  const carriers = [
    { value: NO_CARRIER, label: "No carrier (self-driven)" },
    ...runTransferCarriers(!!indiaPostOffer),
  ]

  // Where JYT said this run's goods go. When set, the destination is not the
  // partner's to pick: the drawer shows it and the backend uses it.
  const { production_run: runDetail } = usePartnerProductionRun(runId, {
    enabled: isCompleted && !!runId,
  } as any) as any
  const sendTo = runDetail?.send_to ?? null
  const sendToAddress = sendTo
    ? [sendTo.address_1, sendTo.address_2, sendTo.city, sendTo.province, sendTo.postal_code]
        .filter(Boolean)
        .join(", ")
    : ""

  // Destinations the partner can pick. Cross-party hops (to another partner's
  // or a JYT warehouse) are admin-initiated for now — the partner store scope
  // doesn't see those locations.
  const { stock_locations: locations = [] } = useStockLocations(undefined, {
    enabled: isCompleted && open,
  } as any)

  const { mutateAsync: createTransfer, isPending } =
    useCreatePartnerGoodsTransfer(runId)

  const cancel = useCancelGoodsTransfer(runId, {
    onSuccess: () => toast.success(t("partner.workOrders.pieces.cancelled")),
    onError: (e) => toast.error(extractErrorMessage(e)),
  })
  const handleCancel = async (transfer: GoodsTransfer) => {
    const ok = await prompt({
      title: t("partner.workOrders.pieces.cancelTitle"),
      description: t("partner.workOrders.pieces.cancelText", { count: transfer.quantity }),
      confirmText: t("partner.workOrders.pieces.cancelConfirm"),
      cancelText: t("partner.workOrders.pieces.keep"),
    })
    if (ok) cancel.mutate(transfer.id)
  }

  const locationName = (id: string) =>
    locations.find((l: any) => l.id === id)?.name || t("partner.workOrders.pieces.unnamedPlace")

  const chosenCarrier = carrierValue(carrier)
  const weightRequired = runTransferNeedsWeight(chosenCarrier)
  const indiaPost = chosenCarrier === "india_post" ? indiaPostOffer : null
  const toLocation = sendTo ? undefined : toLocationId
  const { price, asking } = useIndiaPostPrice(
    indiaPost && toLocation !== "" ? `/partners/production-runs/${runId}/india-post-price` : undefined,
    parcel,
    toLocation
  )
  const parcelReady = indiaPost
    ? isParcelReady(parcel, indiaPost) && price?.state !== "not_offered"
    : runTransferParcelReady(chosenCarrier, positive(weight))

  const handleSubmit = async () => {
    if (!sendTo && !toLocationId) return
    if (!parcelReady) return
    try {
      const res = await createTransfer({
        // JYT's destination is used by the backend when none is sent.
        to_location_id: sendTo ? undefined : toLocationId,
        reason: sendTo?.kind === "customer" ? "customer" : reason,
        carrier: chosenCarrier,
        quantity: positive(quantity),
        weight_grams: positive(weight),
        ...(indiaPost ? parcelBody(parcel, indiaPost) : {}),
        notes: notes.trim() || undefined,
      })
      const sent = res.goods_transfer
      toast.success(
        indiaPost
          ? t("partner.workOrders.indiaPost.sent")
          : sent.awb
            ? `Transfer booked — AWB ${sent.awb}`
            : "Transfer recorded (no carrier booked)"
      )
      setOpen(false)
      setToLocationId("")
      setCarrier(NO_CARRIER)
      setNotes("")
      setQuantity("")
      setWeight("")
      setParcel(EMPTY_PARCEL)
    } catch (e) {
      toast.error(extractErrorMessage(e))
    }
  }

  if (!isCompleted) return null

  return (
    <div className="flex flex-col gap-y-3 border-t px-6 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-x-2">
          <Heading level="h3">Goods movement</Heading>
          {transfers.length > 0 && (
            <Badge size="2xsmall">{transfers.length}</Badge>
          )}
        </div>
        <Button size="small" variant="secondary" onClick={() => setOpen(true)}>
          Move to next location
        </Button>
      </div>

      {isLoading ? (
        <ListSkeleton rows={1} className="" />
      ) : transfers.length === 0 ? (
        <Text size="small" className="text-ui-fg-subtle">
          {t("partner.workOrders.pieces.notMoved")}
        </Text>
      ) : (
        <div className="flex flex-col gap-y-2">
          {transfers.map((transfer) => (
            <div key={transfer.id} className="flex flex-col gap-y-1">
            <div className="flex items-center justify-between gap-x-3">
              <Text size="small">
                {transfer.quantity} × →{" "}
                {transfer.to_location_id
                  ? sendTo?.location_id === transfer.to_location_id
                    ? sendTo.name
                    : (transfer.to_location_name ?? locationName(transfer.to_location_id))
                  : transfer.to_order_id
                    ? "Customer"
                    : "—"}
                <span className="text-ui-fg-subtle"> · {transfer.reason}</span>
              </Text>
              <div className="flex shrink-0 items-center gap-x-2">
                {canCancelTransfer(transfer) && (
                  <Button
                    size="small"
                    variant="transparent"
                    disabled={cancel.isPending}
                    onClick={() => void handleCancel(transfer)}
                  >
                    {t("partner.workOrders.pieces.cancel")}
                  </Button>
                )}
                {isWaiting(transfer) ? (
                  <Badge size="2xsmall" color="orange">
                    {t("partner.workOrders.indiaPost.waiting")}
                  </Badge>
                ) : (
                  <Badge size="2xsmall" color={STATUS_COLOR[transfer.status]}>
                    {transfer.status.replace("_", " ")}
                  </Badge>
                )}
              </div>
            </div>
            <CourierBookingNote booking={transfer.courier_booking} parcel={transfer.shipment} />
            </div>
          ))}
        </div>
      )}

      <Drawer open={open} onOpenChange={setOpen}>
        <Drawer.Content>
          <StackedModalProvider onOpenChange={() => undefined}>
          <Drawer.Header>
            <Drawer.Title>Move goods to the next location</Drawer.Title>
          </Drawer.Header>
          <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
            <div className="flex flex-col gap-y-1">
              <Label size="small">Destination</Label>
              {sendTo ? (
                <div className="rounded-md border px-3 py-2">
                  <Text size="small" weight="plus">
                    {sendTo.name ||
                      (sendTo.kind === "customer" ? "Customer" : "JYT location")}
                  </Text>
                  {sendToAddress && (
                    <Text size="small" className="text-ui-fg-subtle">
                      {sendToAddress}
                      {sendTo.phone ? ` · ${sendTo.phone}` : ""}
                    </Text>
                  )}
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {t(
                      runDetail?.metadata?.producer_partner_id &&
                        sendTo.kind === "location" &&
                        runDetail?.send_to_set_by !== "jyt"
                        ? "partner.workOrders.pieces.setByProducer"
                        : "partner.workOrders.pieces.setByJyt"
                    )}
                  </Text>
                </div>
              ) : (
                <Select value={toLocationId} onValueChange={setToLocationId}>
                  <Select.Trigger>
                    <Select.Value placeholder="Select a location" />
                  </Select.Trigger>
                  <Select.Content>
                    {locations.map((l: any) => (
                      <Select.Item key={l.id} value={l.id}>
                        {l.name}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              )}
            </div>

            <div className="flex flex-col gap-y-1">
              <Label size="small">Reason</Label>
              <Select
                value={reason}
                onValueChange={(v) => setReason(v as GoodsTransfer["reason"])}
              >
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  {REASONS.map((r) => (
                    <Select.Item key={r.value} value={r.value}>
                      {r.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>

            <div className="flex flex-col gap-y-1">
              <Label size="small">Carrier</Label>
              <Select value={carrier} onValueChange={setCarrier}>
                <Select.Trigger>
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  {carriers.map((c) => (
                    <Select.Item key={c.value} value={c.value}>
                      {c.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
              {!indiaPost && (
                <Text size="xsmall" className="text-ui-fg-subtle">
                  Booking a carrier generates an AWB and label from the source
                  location's registered pickup.
                </Text>
              )}
            </div>
            {indiaPost && <IndiaPostFields offer={indiaPost} value={parcel} onChange={setParcel} price={price} asking={asking} />}

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-y-1">
                <Label size="small">Units</Label>
                <Input
                  type="number"
                  min={1}
                  placeholder="All produced"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </div>
              {!indiaPost && (
              <div className="flex flex-col gap-y-1">
                <Label size="small">
                  {weightRequired ? "Weight (g, needed for DTDC)" : "Weight (g)"}
                </Label>
                <Input
                  type="number"
                  min={1}
                  placeholder="500"
                  value={weight}
                  aria-invalid={!parcelReady}
                  onChange={(e) => setWeight(e.target.value)}
                />
                {!parcelReady && (
                  <Text size="xsmall" className="text-ui-fg-error">
                    DTDC needs the parcel's weight.
                  </Text>
                )}
              </div>
              )}
            </div>

            <div className="flex flex-col gap-y-1">
              <Label size="small">Notes</Label>
              <Input
                placeholder="Optional"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </Drawer.Body>
          <Drawer.Footer>
            <Button
              variant="secondary"
              size="small"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              size="small"
              isLoading={isPending}
              disabled={(!sendTo && !toLocationId) || !parcelReady}
              onClick={handleSubmit}
            >
              {indiaPost
                ? t("partner.workOrders.indiaPost.send")
                : chosenCarrier
                  ? "Book & move"
                  : "Record movement"}
            </Button>
          </Drawer.Footer>
          </StackedModalProvider>
        </Drawer.Content>
      </Drawer>
    </div>
  )
}

export default GoodsTransferSection
