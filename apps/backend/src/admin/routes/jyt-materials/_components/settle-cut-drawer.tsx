import { useEffect, useState } from "react"
import { Badge, Button, Drawer, Input, Label, Text, Textarea, toast } from "@medusajs/ui"

import { AdminJytMaterialLine, SettleCutResult, useSettleCutFabric } from "../../../hooks/api/jyt-materials"
import { inr, qty, unitWord } from "./line-labels"

type Step = "what" | "check"

/**
 * Cut fabric on cancelled work (#2990). The founder's rule: the producer pays
 * for the metres that were cut, at the price the line was billed (cost, JYT's
 * fee, GST); the rest goes back to JYT as if the work had been cancelled
 * before cutting. A credit, never money back.
 *
 * Two steps: say how much was cut, then read what the server will do (a
 * preview that writes nothing) before confirming.
 */
export const SettleCutDrawer = ({ line, onClose }: { line: AdminJytMaterialLine | null; onClose: () => void }) => (
  <Drawer open={!!line} onOpenChange={(open) => !open && onClose()}>
    <Drawer.Content>{line ? <SettleCutForm key={line.id} line={line} onClose={onClose} /> : null}</Drawer.Content>
  </Drawer>
)

const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className="flex items-baseline justify-between gap-x-4 py-1.5">
    <Text size="small" leading="compact" className="text-ui-fg-subtle">{label}</Text>
    <Text size="small" leading="compact" weight={strong ? "plus" : "regular"}>{value}</Text>
  </div>
)

const SettleCutForm = ({ line, onClose }: { line: AdminJytMaterialLine; onClose: () => void }) => {
  const logged = Number(line.consumed_quantity ?? 0)
  const accepted = Number(line.accepted_quantity ?? line.quantity)
  const [step, setStep] = useState<Step>("what")
  // What consumption took off the line is the starting point; the admin corrects it.
  const [cut, setCut] = useState(logged > 0 ? String(logged) : "")
  const [notes, setNotes] = useState("")
  const [preview, setPreview] = useState<SettleCutResult | null>(null)
  const { mutateAsync, isPending } = useSettleCutFabric(line.id)

  const cutN = Number(cut)
  const problem =
    cut.trim() === "" || !Number.isFinite(cutN) || cutN < 0
      ? "Enter how much was cut. Enter 0 if nothing was cut."
      : cutN > accepted + 1e-9
      ? `Only ${qty(accepted, line.unit)} was accepted on this line.`
      : cutN + 1e-9 < logged
      ? `${qty(logged, line.unit)} already came off stock as cut. The cut cannot be less than that.`
      : null

  // Any change to the answer makes the earlier preview stale.
  useEffect(() => setPreview(null), [cut, notes])

  const toCheck = async () => {
    if (problem) return toast.error(problem)
    try {
      setPreview(await mutateAsync({ cut_quantity: cutN, notes: notes.trim() || undefined, preview: true }))
      setStep("check")
    } catch (e: any) {
      toast.error(e?.message ?? "This cannot be done.")
    }
  }

  const confirm = async () => {
    try {
      const out = await mutateAsync({ cut_quantity: cutN, notes: notes.trim() || undefined })
      toast.success(
        out.already_settled
          ? "This line was already settled. Nothing changed."
          : `Settled: the producer pays ${inr(out.new_amount)} for ${qty(out.cut_quantity, line.unit)} cut. ${qty(out.released_quantity, line.unit)} went back to JYT.`
      )
      onClose()
    } catch (e: any) {
      toast.error(e?.message ?? "This could not be saved.")
    }
  }

  const how = (p: SettleCutResult) =>
    p.credit <= 0
      ? "Nothing more comes off the bill."
      : p.payment_case === "paid"
      ? `The producer has paid. ${inr(p.credit)} becomes a credit on the bill. No money is sent back.`
      : p.payment_case === "on_account"
      ? `On account. What the producer owes drops by ${inr(p.credit)}.`
      : `Not paid yet. The bill drops by ${inr(p.credit)} and the open pay link is replaced with one for the new amount.`

  return (
    <>
      <Drawer.Header>
        <Drawer.Title>Settle cut fabric</Drawer.Title>
        <Drawer.Description className="sr-only">The producer pays for the cut metres only; the rest goes back to JYT</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
        <div className="flex items-center gap-x-2 border-b px-6 py-3">
          <Badge size="2xsmall" color={step === "what" ? "blue" : "green"}>1</Badge>
          <Text size="small" weight={step === "what" ? "plus" : "regular"}>What was cut</Text>
          <Badge size="2xsmall" color={step === "check" ? "blue" : "grey"}>2</Badge>
          <Text size="small" weight={step === "check" ? "plus" : "regular"}>Check</Text>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <div className="bg-ui-bg-subtle mb-4 rounded-lg px-4 py-3">
            <Text size="small" leading="compact" weight="plus">
              {line.title ?? "Material"} · {qty(accepted, line.unit)} accepted
            </Text>
            <Text size="small" leading="compact" className="text-ui-fg-subtle">
              {line.producer_name ?? line.producer_partner_id} · {line.design_name ?? line.design_id} · billed {inr(line.amount)}
            </Text>
          </div>

          {step === "what" ? (
            <div className="flex flex-col gap-y-4">
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                {line.cancel_review?.why ?? "The work was called off"}. The producer pays only for what was cut; the rest goes back to
                JYT. {logged > 0 ? `Consumption took ${qty(logged, line.unit)} off this line.` : "No cut came off stock on this line."}{" "}
                {line.cancel_review?.settle_reason ? `It was not settled by itself because ${line.cancel_review.settle_reason}.` : ""}
              </Text>
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">How much was cut ({unitWord(line.unit) || "units"})</Label>
                <Input type="number" min={0} step="any" value={cut} onChange={(e) => setCut(e.target.value)} />
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  Ask the maker. Enter 0 if nothing was cut: the whole line is then released.
                </Text>
              </div>
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">Note (optional)</Label>
                <Textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
              </div>
            </div>
          ) : preview ? (
            <div className="flex flex-col gap-y-3">
              <div className="divide-y rounded-lg border px-4">
                <Row label="Cut (the producer pays for this)" value={qty(preview.cut_quantity, line.unit)} strong />
                <Row label="Released (goes back to JYT)" value={qty(preview.released_quantity, line.unit)} />
                <Row label="On the bill now" value={inr(preview.old_amount)} />
                <Row label="On the bill after" value={inr(preview.new_amount)} strong />
                <Row label="Credit" value={inr(preview.credit)} />
                {preview.freight_amount > 0 ? <Row label="Freight (stays billed)" value={inr(preview.freight_amount)} /> : null}
              </div>
              <Text size="small" leading="compact" className="text-ui-fg-subtle">{how(preview)}</Text>
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                The new amount is the cut metres at the price this line was billed: cost, JYT's fee and GST.
              </Text>
              {preview.cut_quantity > 0 ? (
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  {qty(preview.returned_quantity, line.unit)} stays at the maker, held as JYT's own (not the maker's to sell, offered to no
                  producer).
                  {preview.returned_quantity + 1e-9 < preview.released_quantity
                    ? ` Only ${qty(preview.returned_quantity, line.unit)} stands there on the stock count, so that is what is held.`
                    : ""}
                </Text>
              ) : (
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  Nothing was cut, so the line is taken back like any cancel before cutting.
                </Text>
              )}
              {preview.unlogged_cut_quantity > 0 ? (
                <Text size="small" leading="compact" className="text-ui-fg-subtle">
                  {qty(preview.unlogged_cut_quantity, line.unit)} of the cut was never logged as used. It comes off the maker's stock count
                  now ({qty(preview.stock_before, line.unit)} to {qty(preview.stock_after, line.unit)}).
                </Text>
              ) : null}
              {preview.pending_logs > 0 ? (
                <Text size="small" leading="compact" className="text-ui-fg-error">
                  {preview.pending_logs} consumption log{preview.pending_logs === 1 ? "" : "s"} for this fabric {preview.pending_logs === 1 ? "has" : "have"} not
                  come off stock. After you confirm, {preview.pending_logs === 1 ? "it" : "they"} will not draw on this line: make sure the cut
                  you entered covers {preview.pending_logs === 1 ? "it" : "them"}.
                </Text>
              ) : null}
              {notes.trim() ? <Text size="small" leading="compact" className="text-ui-fg-subtle">Note: {notes.trim()}</Text> : null}
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                After you confirm, this cannot be settled again. The producer is told what was cut, what they pay and what went back.
              </Text>
            </div>
          ) : null}
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        <div className="flex items-center justify-end gap-x-2">
          <Drawer.Close asChild>
            <Button size="small" variant="secondary">Cancel</Button>
          </Drawer.Close>
          {step === "check" ? (
            <>
              <Button size="small" variant="secondary" disabled={isPending} onClick={() => setStep("what")}>Back</Button>
              <Button size="small" isLoading={isPending} disabled={isPending || !preview} onClick={confirm}>
                Settle it
              </Button>
            </>
          ) : (
            <Button size="small" isLoading={isPending} disabled={isPending} onClick={toCheck}>Continue</Button>
          )}
        </div>
      </Drawer.Footer>
    </>
  )
}
