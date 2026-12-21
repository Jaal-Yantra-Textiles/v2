import { useEffect, useState } from "react"
import { Badge, Button, Drawer, Input, Label, RadioGroup, Text, Textarea, toast } from "@medusajs/ui"

import { AdminJytMaterialLine, QualityFailureResult, useMaterialQualityFailure } from "../../../hooks/api/jyt-materials"
import { inr, qty, unitWord } from "./line-labels"

type Step = "what" | "check"

/**
 * Bad fabric found AFTER the maker counted it in (#2990). The founder's rule:
 * one free replacement of the failed metres, or a credit for them in full
 * (cost + fee + GST). Once per line. Never money back, nothing for labour.
 *
 * Two steps: say what failed and how to make it right, then read what the
 * server will do (a preview that writes nothing) before confirming.
 */
export const BadFabricDrawer = ({ line, onClose }: { line: AdminJytMaterialLine | null; onClose: () => void }) => (
  <Drawer open={!!line} onOpenChange={(open) => !open && onClose()}>
    <Drawer.Content>{line ? <BadFabricForm key={line.id} line={line} onClose={onClose} /> : null}</Drawer.Content>
  </Drawer>
)

const BadFabricForm = ({ line, onClose }: { line: AdminJytMaterialLine; onClose: () => void }) => {
  const [step, setStep] = useState<Step>("what")
  const [failed, setFailed] = useState("")
  const [remedy, setRemedy] = useState<"replace" | "credit">("replace")
  const [notes, setNotes] = useState("")
  const [preview, setPreview] = useState<QualityFailureResult | null>(null)
  const { mutateAsync, isPending } = useMaterialQualityFailure(line.id)

  const accepted = Number(line.accepted_quantity ?? line.quantity)
  const failedN = Number(failed || 0)
  const problem = !(failedN > 0)
    ? "Enter how much failed."
    : failedN > accepted + 1e-9
    ? `Only ${qty(accepted, line.unit)} was accepted on this line.`
    : !notes.trim()
    ? "Say what is wrong with the fabric."
    : null

  // Any change to the answer makes the earlier preview stale.
  useEffect(() => setPreview(null), [failed, remedy, notes])

  const toCheck = async () => {
    if (problem) return toast.error(problem)
    try {
      setPreview(await mutateAsync({ failed_quantity: failedN, remedy, notes: notes.trim(), preview: true }))
      setStep("check")
    } catch (e: any) {
      toast.error(e?.message ?? "This cannot be done.")
    }
  }

  const confirm = async () => {
    try {
      const out = await mutateAsync({ failed_quantity: failedN, remedy, notes: notes.trim() })
      toast.success(
        out.remedy === "credit"
          ? `${inr(out.credit)} credited on the producer's bill.`
          : `${qty(out.replacement_quantity, line.unit)} set aside as a free replacement and sent to the maker.`
      )
      onClose()
    } catch (e: any) {
      toast.error(e?.message ?? "This could not be saved.")
    }
  }

  return (
    <>
      <Drawer.Header>
        <Drawer.Title>Bad fabric</Drawer.Title>
        <Drawer.Description className="sr-only">Replace the failed fabric once for free, or credit it</Drawer.Description>
      </Drawer.Header>
      <Drawer.Body className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
        <div className="flex items-center gap-x-2 border-b px-6 py-3">
          <Badge size="2xsmall" color={step === "what" ? "blue" : "green"}>1</Badge>
          <Text size="small" weight={step === "what" ? "plus" : "regular"}>What failed</Text>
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
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">How much failed ({unitWord(line.unit) || "units"})</Label>
                <Input type="number" min={0} step="any" value={failed} onChange={(e) => setFailed(e.target.value)} />
              </div>
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">How to make it right</Label>
                <RadioGroup value={remedy} onValueChange={(v) => setRemedy(v as "replace" | "credit")} className="flex flex-col gap-y-2">
                  <RadioGroup.ChoiceBox
                    value="replace"
                    label="Replace it once, free"
                    description="The same quantity is taken from a JYT shelf, sent to the maker and added to the bill at zero."
                  />
                  <RadioGroup.ChoiceBox
                    value="credit"
                    label="Credit it on the bill"
                    description="The failed quantity is credited in full: cost, JYT's fee and GST. A credit, not money back."
                  />
                </RadioGroup>
              </div>
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">What is wrong with it</Label>
                <Textarea value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                This can be done once per line. Nothing is paid for the maker's labour.
              </Text>
            </div>
          ) : preview ? (
            <div className="flex flex-col gap-y-3">
              <Text size="small" leading="compact" weight="plus">
                {preview.remedy === "credit"
                  ? `${inr(preview.credit)} will be credited on the producer's bill.`
                  : `${qty(preview.replacement_quantity, line.unit)} will be replaced for free.`}
              </Text>
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                {preview.remedy === "credit"
                  ? `That is ${qty(preview.failed_quantity, line.unit)} at the price it was billed: cost, fee and GST. It lowers what the producer owes; no money is sent back.`
                  : "It is taken from a JYT shelf now, held for this design, and a transfer to the maker is made. The maker counts it in like the first delivery. The bill does not change."}
              </Text>
              <Text size="small" leading="compact" className="text-ui-fg-subtle">Reason: {notes.trim()}</Text>
              <Text size="small" leading="compact" className="text-ui-fg-subtle">
                After you confirm, this line cannot be claimed again.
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
                {remedy === "credit" ? "Credit the bill" : "Send the replacement"}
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
