import { Badge, Heading, Input, Label, Prompt, Text, Textarea, toast } from "@medusajs/ui"
import { ArrowUturnLeft, Check, Plus, XCircle } from "@medusajs/icons"
import { useState } from "react"
import { useNavigate } from "react-router-dom"

import { ActionMenu, type Action } from "../common/action-menu"
import {
  useCancelMaterialTransfer,
  useMaterialLoans,
  useReceiveMaterialTransfer,
  type AdminMaterialLoan,
  type AdminMaterialTransfer,
} from "../../hooks/api/material-loans"
import { useStockLocations } from "../../hooks/api/stock_location"

/**
 * Material ON LOAN to a production run (#2719) — the run's INPUTS moving in
 * and back, beside "Goods movement" (its output moving on).
 *
 * Dye, cloth or a frame we own goes to the partner for this run; once counted
 * in it is set aside for the run. When the run completes or is cancelled, a
 * DRAFT return for whatever was not used is created automatically. Every leg
 * moves stock only when somebody counts it in — the "Receive" action here.
 */

const STATUS_COLOR: Record<AdminMaterialTransfer["status"], "grey" | "blue" | "green" | "red"> = {
  draft: "grey",
  in_transit: "blue",
  delivered: "green",
  cancelled: "red",
}

const STATUS_LABEL: Record<AdminMaterialTransfer["status"], string> = {
  draft: "return drafted",
  in_transit: "on the way",
  delivered: "counted in",
  cancelled: "cancelled",
}

const fmt = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : String(Math.round(Number(n) * 1000) / 1000)

const errorMessage = (e: any): string =>
  e?.message || e?.response?.data?.message || "Something went wrong"

type Receiving = { transfer: AdminMaterialTransfer; itemLabel: string; leg: "loan" | "return" }
type Cancelling = Receiving

export const MaterialLoanSection = ({ runId }: { runId: string }) => {
  const navigate = useNavigate()
  const [receiving, setReceiving] = useState<Receiving | null>(null)
  const [receivedQty, setReceivedQty] = useState("")
  const [receiveNotes, setReceiveNotes] = useState("")
  const [cancelling, setCancelling] = useState<Cancelling | null>(null)
  const [cancelReason, setCancelReason] = useState("")

  const { material_loans: loans = [], isLoading } = useMaterialLoans(runId)
  // Loaded on mount, not when a prompt opens: every row names its locations.
  const { stock_locations: locations = [] } = useStockLocations(undefined, {
    enabled: !!runId,
  } as any)
  const { mutateAsync: receive, isPending: isReceiving } = useReceiveMaterialTransfer(runId)
  const { mutateAsync: cancel, isPending: isCancelling } = useCancelMaterialTransfer(runId)

  const openCancel = (c: Cancelling) => {
    setCancelling(c)
    setCancelReason("")
  }

  const handleCancel = async () => {
    if (!cancelling || !cancelReason.trim()) return
    try {
      await cancel({ transferId: cancelling.transfer.id, reason: cancelReason.trim() })
      toast.success(
        cancelling.leg === "return"
          ? "Return cancelled — the partner keeps the leftover"
          : "Loan cancelled — the material stays where it was"
      )
      setCancelling(null)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const locationName = (id?: string | null) =>
    locations.find((l: any) => l.id === id)?.name || id || "—"

  const itemLabel = (l: AdminMaterialLoan) =>
    l.inventory_item?.title || l.inventory_item?.sku || l.inventory_item_id || "Material"

  const openReceive = (r: Receiving) => {
    setReceiving(r)
    setReceivedQty(String(r.transfer.quantity ?? ""))
    setReceiveNotes("")
  }

  const handleReceive = async () => {
    if (!receiving) return
    // Blank means "all of it" — the common case.
    const trimmed = receivedQty.trim()
    const parsed = trimmed === "" ? undefined : Number(trimmed)
    if (parsed !== undefined && (Number.isNaN(parsed) || parsed < 0)) {
      toast.error("Counted quantity must be zero or more")
      return
    }
    try {
      const receipt = await receive({
        transferId: receiving.transfer.id,
        received_quantity: parsed,
        notes: receiveNotes.trim() || undefined,
      })
      toast.success(
        `Counted ${fmt(receipt.quantity)} in at ${locationName(receiving.transfer.to_location_id)}` +
          (receipt.shortfall ? ` — ${fmt(receipt.shortfall)} short` : "") +
          (receipt.moved ? "" : ` · no stock moved (${receipt.skip_reason})`)
      )
      setReceiving(null)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  return (
    <div className="flex flex-col gap-y-3 border-t px-6 py-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-x-2">
          <Heading level="h3">Material on loan</Heading>
          {loans.length > 0 && <Badge size="2xsmall">{loans.length}</Badge>}
        </div>
        <ActionMenu
          groups={[
            {
              actions: [
                {
                  icon: <Plus />,
                  label: "Lend material to this run",
                  onClick: () => navigate("lend-material"),
                },
              ],
            },
          ]}
        />
      </div>

      {isLoading ? null : loans.length === 0 ? (
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          Nothing lent to this run. Send dye, cloth or tools it needs from another
          location — it is set aside for this run when counted in, and whatever is
          left is drafted back home when the run is done.
        </Text>
      ) : (
        <div className="flex flex-col gap-y-3">
          {loans.map((l) => {
            const label = itemLabel(l)
            const loanActions: Action[] = []
            if (l.status === "draft" || l.status === "in_transit") {
              loanActions.push({
                icon: <Check />,
                label: `Count in at ${locationName(l.to_location_id)}`,
                onClick: () => openReceive({ transfer: l, itemLabel: label, leg: "loan" }),
              })
              loanActions.push({
                icon: <XCircle />,
                label: "Cancel this loan",
                onClick: () => openCancel({ transfer: l, itemLabel: label, leg: "loan" }),
              })
            }

            return (
              <div key={l.id} className="flex flex-col gap-y-1">
                <div className="flex items-center justify-between gap-x-3">
                  <Text size="small" leading="compact" weight="plus">
                    {fmt(l.quantity)} × {label}
                    <span className="text-ui-fg-subtle font-normal">
                      {" "}
                      · {locationName(l.from_location_id)} → {locationName(l.to_location_id)}
                    </span>
                  </Text>
                  <div className="flex items-center gap-x-2">
                    <Badge size="2xsmall" color={STATUS_COLOR[l.status]}>
                      {l.status === "draft" ? "planned" : STATUS_LABEL[l.status]}
                    </Badge>
                    {loanActions.length > 0 && <ActionMenu groups={[{ actions: loanActions }]} />}
                  </div>
                </div>

                <Text size="xsmall" leading="compact" className="text-ui-fg-subtle">
                  {l.status === "cancelled"
                    ? `Cancelled before it was counted in — nothing moved${
                        (l as any).metadata?.cancel_reason
                          ? ` · ${(l as any).metadata.cancel_reason}`
                          : ""
                      }`
                    : `${
                        l.balance
                          ? `Received ${fmt(l.balance.received)} · used ${fmt(
                              l.balance.used
                            )} · ${fmt(l.balance.left)} left`
                          : "Not counted in yet — still on the books at the origin"
                      }${
                        l.return_to_origin
                          ? " · leftover comes back when the run is done"
                          : " · stays with the partner"
                      }`}
                </Text>

                {l.returns.map((r) => {
                  const returnActions: Action[] =
                    r.status === "draft" || r.status === "in_transit"
                      ? [
                          {
                            icon: <Check />,
                            label: `Count in at ${locationName(r.to_location_id)}`,
                            onClick: () =>
                              openReceive({ transfer: r, itemLabel: label, leg: "return" }),
                          },
                          {
                            icon: <XCircle />,
                            label: "Cancel — partner keeps it",
                            onClick: () =>
                              openCancel({ transfer: r, itemLabel: label, leg: "return" }),
                          },
                        ]
                      : []
                  return (
                    <div
                      key={r.id}
                      className="bg-ui-bg-subtle flex items-center justify-between gap-x-3 rounded-md px-3 py-2"
                    >
                      <div className="flex items-center gap-x-2">
                        <ArrowUturnLeft className="text-ui-fg-muted" />
                        <Text size="small" leading="compact">
                          Return {fmt(r.quantity)} · {locationName(r.from_location_id)} →{" "}
                          {locationName(r.to_location_id)}
                        </Text>
                      </div>
                      <div className="flex items-center gap-x-2">
                        <Badge size="2xsmall" color={STATUS_COLOR[r.status]}>
                          {STATUS_LABEL[r.status]}
                        </Badge>
                        {returnActions.length > 0 && (
                          <ActionMenu groups={[{ actions: returnActions }]} />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}

      {/* Counting in is the normal path, not a destructive one. */}
      <Prompt
        variant="confirmation"
        open={!!receiving}
        onOpenChange={(o) => !o && setReceiving(null)}
      >
        <Prompt.Content>
          <Prompt.Header>
            <Prompt.Title>
              Count in at {locationName(receiving?.transfer.to_location_id)}
            </Prompt.Title>
            <Prompt.Description>
              {receiving?.leg === "return"
                ? `The leftover ${receiving?.itemLabel} arrived home. Counting it in moves it back onto this location's stock.`
                : `The ${receiving?.itemLabel} arrived at the partner. Counting it in moves the stock there and sets it aside for this run.`}
            </Prompt.Description>
          </Prompt.Header>
          <div className="flex flex-col gap-y-3 px-6 pb-4">
            <div className="flex flex-col gap-y-1">
              <Label size="xsmall" weight="plus">
                Counted quantity
              </Label>
              <Input
                size="small"
                type="number"
                min={0}
                step="any"
                value={receivedQty}
                onChange={(e) => setReceivedQty(e.target.value)}
              />
              <Text size="xsmall" className="text-ui-fg-subtle">
                Sent {fmt(receiving?.transfer.quantity)}. Leave as is if all of it arrived.
              </Text>
            </div>
            <div className="flex flex-col gap-y-1">
              <Label size="xsmall" weight="plus">
                Note (optional)
              </Label>
              <Textarea
                value={receiveNotes}
                onChange={(e) => setReceiveNotes(e.target.value)}
                rows={2}
              />
            </div>
          </div>
          <Prompt.Footer>
            <Prompt.Cancel disabled={isReceiving}>Cancel</Prompt.Cancel>
            <Prompt.Action onClick={handleReceive} disabled={isReceiving}>
              Count in
            </Prompt.Action>
          </Prompt.Footer>
        </Prompt.Content>
      </Prompt>

      <Prompt open={!!cancelling} onOpenChange={(o) => !o && setCancelling(null)}>
        <Prompt.Content>
          <Prompt.Header>
            <Prompt.Title>
              {cancelling?.leg === "return" ? "Cancel this return?" : "Cancel this loan?"}
            </Prompt.Title>
            <Prompt.Description>
              {cancelling?.leg === "return"
                ? `The leftover ${cancelling?.itemLabel} stays with the partner and is not drafted back again. No stock moves.`
                : `The ${cancelling?.itemLabel} was never counted in, so it is still on the books at ${locationName(
                    cancelling?.transfer.from_location_id
                  )}. No stock moves.`}
            </Prompt.Description>
          </Prompt.Header>
          <div className="flex flex-col gap-y-1 px-6 pb-4">
            <Label size="xsmall" weight="plus">
              Reason
            </Label>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              rows={2}
              placeholder={
                cancelling?.leg === "return" ? "e.g. partner keeps the leftover dye" : "e.g. sent the wrong colour"
              }
            />
          </div>
          <Prompt.Footer>
            <Prompt.Cancel disabled={isCancelling}>Keep it</Prompt.Cancel>
            <Prompt.Action
              onClick={handleCancel}
              disabled={isCancelling || !cancelReason.trim()}
            >
              Cancel it
            </Prompt.Action>
          </Prompt.Footer>
        </Prompt.Content>
      </Prompt>
    </div>
  )
}
