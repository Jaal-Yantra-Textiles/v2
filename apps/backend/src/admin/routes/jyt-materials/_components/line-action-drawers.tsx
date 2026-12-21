import { useEffect, useState } from "react"
import { Button, Drawer, Input, Label, Text, Textarea, toast } from "@medusajs/ui"

import {
  AdminJytMaterialLine,
  LeftoverResult,
  useCloseMaterialLeftover,
  useResolveMaterialShortfall,
  useSetMaterialFreight,
} from "../../../hooks/api/jyt-materials"
import { inr, qty } from "./line-labels"

const LineSummary = ({ line }: { line: AdminJytMaterialLine }) => (
  <div className="bg-ui-bg-subtle rounded-lg px-4 py-3">
    <Text size="small" leading="compact" weight="plus">
      {line.title ?? "Material"} · {qty(line.accepted_quantity ?? line.quantity, line.unit)}
    </Text>
    <Text size="small" leading="compact" className="text-ui-fg-subtle">
      {line.producer_name ?? line.producer_partner_id} · {line.design_name ?? line.design_id}
      {line.maker ? ` · at ${line.maker.name ?? line.maker.id}` : ""}
    </Text>
  </div>
)

/**
 * A finished run with NO fabric use logged was not closed by itself: nothing
 * is returned to JYT on a guess. The admin looks at what is left, reads the
 * preview (it writes nothing) and confirms. The unused fabric becomes JYT's
 * again at the maker; the producer gets no credit for it.
 */
export const LeftoverDrawer = ({ line, onClose }: { line: AdminJytMaterialLine | null; onClose: () => void }) => (
  <Drawer open={!!line} onOpenChange={(open) => !open && onClose()}>
    <Drawer.Content>{line ? <LeftoverForm key={line.id} line={line} onClose={onClose} /> : null}</Drawer.Content>
  </Drawer>
)

const LeftoverForm = ({ line, onClose }: { line: AdminJytMaterialLine; onClose: () => void }) => {
  const runId = line.leftover_review?.run_id ?? ""
  const { mutateAsync, isPending } = useCloseMaterialLeftover()
  const [preview, setPreview] = useState<LeftoverResult | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    if (!runId) return
    mutateAsync({ run_id: runId, preview: true, admin_confirmed: true })
      .then(setPreview)
      .catch((e: any) => setFailed(e?.message ?? "The preview could not be read."))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opened line
  }, [runId])

  const mine = preview?.lines.find((l) => l.line_id === line.id) ?? null
  const others = (preview?.lines ?? []).filter((l) => l.line_id !== line.id && l.action === "close")

  const confirm = async () => {
    try {
      const out = await mutateAsync({ run_id: runId, admin_confirmed: true })
      const closed = out.lines.filter((l) => l.action === "close")
      toast.success(closed.length ? `${closed.length} line${closed.length === 1 ? "" : "s"} closed. The unused fabric is JYT's again.` : "Nothing was closed.")
      onClose()
    } catch (e: any) {
      toast.error(e?.message ?? "This could not be saved.")
    }
  }

  return (
    <>
      <Drawer.Header>
        <Drawer.Title>Close leftover</Drawer.Title>
        <Drawer.Description className="sr-only">Return unused JYT fabric to JYT after a finished run</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="flex min-h-0 flex-1 flex-col gap-y-4 overflow-y-auto p-6">
        <LineSummary line={line} />
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          Run {runId || "unknown"} finished, but {line.leftover_review?.reason ?? "nothing was logged as used"}. Check with the maker what is
          really left before you confirm.
        </Text>
        {failed ? (
          <Text size="small" leading="compact" className="text-ui-fg-error">{failed}</Text>
        ) : !preview ? (
          <Text size="small" leading="compact" className="text-ui-fg-subtle">Reading what would happen…</Text>
        ) : mine?.action === "close" ? (
          <>
            <Text size="small" leading="compact" weight="plus">
              {qty(mine.leftover_quantity, line.unit)} goes back to JYT.
            </Text>
            <Text size="small" leading="compact" className="text-ui-fg-subtle">
              It stays at the maker, held as JYT's own (not the maker's to sell, offered to no producer). The producer still pays for
              everything that was attached: no credit for unused fabric.
            </Text>
            {others.length ? (
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                {others.length} other line{others.length === 1 ? "" : "s"} of this run will be closed with it.
              </Text>
            ) : null}
          </>
        ) : (
          <Text size="small" leading="compact" className="text-ui-fg-error">
            This line cannot be closed yet: {mine?.reason ?? preview.status.replace(/_/g, " ")}.
          </Text>
        )}
      </Drawer.Body>
      <Drawer.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          <Button size="small" isLoading={isPending} disabled={isPending || mine?.action !== "close"} onClick={confirm}>
            Return it to JYT
          </Button>
        </div>
      </Drawer.Footer>
    </>
  )
}

/**
 * Freight JYT paid to get the fabric to the maker. The producer is billed
 * HALF, with no fee; JYT absorbs the other half. Stating it again replaces
 * the earlier figure; 0 removes it.
 */
export const FreightDrawer = ({ line, onClose }: { line: AdminJytMaterialLine | null; onClose: () => void }) => (
  <Drawer open={!!line} onOpenChange={(open) => !open && onClose()}>
    <Drawer.Content>{line ? <FreightForm key={line.id} line={line} onClose={onClose} /> : null}</Drawer.Content>
  </Drawer>
)

const FreightForm = ({ line, onClose }: { line: AdminJytMaterialLine; onClose: () => void }) => {
  const [amount, setAmount] = useState(line.freight_actual_amount != null ? String(line.freight_actual_amount) : "")
  const [notes, setNotes] = useState("")
  const { mutateAsync, isPending } = useSetMaterialFreight(line.id)
  const actual = Number(amount || 0)
  // The server's figure is the one billed; this is the same sum, shown before saving.
  const half = Math.floor(actual * 50) / 100

  const save = async () => {
    if (amount.trim() === "" || !(actual >= 0)) return toast.error("Enter what JYT paid for freight. Enter 0 to remove it.")
    try {
      const out = await mutateAsync({ amount: actual, notes: notes.trim() || undefined })
      toast.success(`Producer billed ${inr(out.freight_amount)}; JYT absorbs ${inr(out.freight_absorbed_by_jyt)}. Bill total is now ${inr(out.bill_total)}.`)
      onClose()
    } catch (e: any) {
      toast.error(e?.message ?? "This could not be saved.")
    }
  }

  return (
    <>
      <Drawer.Header>
        <Drawer.Title>Freight to the maker</Drawer.Title>
        <Drawer.Description className="sr-only">Bill the producer half of the freight JYT paid</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="flex min-h-0 flex-1 flex-col gap-y-4 overflow-y-auto p-6">
        <LineSummary line={line} />
        <div className="flex flex-col gap-y-2">
          <Label size="small" weight="plus">What JYT paid for freight (₹)</Label>
          <Input type="number" min={0} step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        {amount.trim() !== "" && actual >= 0 ? (
          <Text size="small" leading="compact" className="text-ui-fg-subtle">
            The producer is billed {inr(half)} (half, no fee). JYT absorbs {inr(Math.round((actual - half) * 100) / 100)}. The bill moves in
            whole rupees, rounded down.
          </Text>
        ) : null}
        <div className="flex flex-col gap-y-2">
          <Label size="small" weight="plus">Note (optional)</Label>
          <Textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          <Button size="small" isLoading={isPending} disabled={isPending} onClick={save}>Save freight</Button>
        </div>
      </Drawer.Footer>
    </>
  )
}

/** The short count already came off the producer's bill; this only records how JYT settled its own side. */
export const ShortfallDrawer = ({ line, onClose }: { line: AdminJytMaterialLine | null; onClose: () => void }) => (
  <Drawer open={!!line} onOpenChange={(open) => !open && onClose()}>
    <Drawer.Content>{line ? <ShortfallForm key={line.id} line={line} onClose={onClose} /> : null}</Drawer.Content>
  </Drawer>
)

const ShortfallForm = ({ line, onClose }: { line: AdminJytMaterialLine; onClose: () => void }) => {
  const [notes, setNotes] = useState("")
  const { mutateAsync, isPending } = useResolveMaterialShortfall(line.id)

  const save = async () => {
    if (!notes.trim()) return toast.error("Say how it was settled.")
    try {
      await mutateAsync({ notes: notes.trim() })
      toast.success("Shortfall marked as settled.")
      onClose()
    } catch (e: any) {
      toast.error(e?.message ?? "This could not be saved.")
    }
  }

  return (
    <>
      <Drawer.Header>
        <Drawer.Title>Mark the shortfall settled</Drawer.Title>
        <Drawer.Description className="sr-only">Record how a short or damaged delivery was settled</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="flex min-h-0 flex-1 flex-col gap-y-4 overflow-y-auto p-6">
        <LineSummary line={line} />
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          {qty(line.shortfall_quantity, line.unit)} arrived short or damaged. The producer's bill was already lowered for it. This only
          records what JYT did about it; it changes no bill and no stock.
        </Text>
        <div className="flex flex-col gap-y-2">
          <Label size="small" weight="plus">How it was settled</Label>
          <Textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          <Button size="small" isLoading={isPending} disabled={isPending} onClick={save}>Mark settled</Button>
        </div>
      </Drawer.Footer>
    </>
  )
}
