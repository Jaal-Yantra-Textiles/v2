import { Eye, EyeSlash, PencilSquare } from "@medusajs/icons"
import { Badge, Button, Container, Drawer, Heading, Input, Label, Select, Switch, Text, toast, usePrompt } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { ActionMenu } from "../../../../components/common/action-menu"
import { AdminBrief, useSaveBriefPart, useUpdateBriefStep, useUpdateQuoteBrief } from "../../../../hooks/api/quote-briefs"

/**
 * A style with more than one kind of piece (#2608): its parts, and which part
 * each step belongs to. Every edit keeps the link and the buyer's answers.
 */

export type PartTarget = { optionId: string; styleTitle: string; part: any | null }
export type StepTarget = { step: any; parts: any[] }

const ALL = "__all__"
const n = (v: number) => Number(v).toLocaleString("en-IN")
const range = (low: number, high: number) => `${n(low)}${high !== low ? `–${n(high)}` : ""}`
const wholeNumber = (s: string) => (/^\d+$/.test(s.trim()) && Number(s) > 0 ? Number(s) : null)

/** Which pieces a step counts. A per-piece step in no part is easy to miss, so it says so. */
export const stepCounts = (step: any, parts: any[]): string | null => {
  const part = parts.find((p) => p.id === step.part_id)
  if (part) return step.per_order ? `${part.title}, charged once` : part.title
  if (step.per_order) return "Once for the order"
  return parts.length ? "All pieces" : null
}

export const PartsCard = ({
  briefId,
  option: o,
  locked,
  onEdit,
}: {
  briefId: string
  option: any
  locked: boolean
  onEdit: (t: PartTarget) => void
}) => {
  const save = useSaveBriefPart(briefId)
  const prompt = usePrompt()
  const tooltip = "This brief is quoted or closed; its parts no longer change."

  const setHidden = async (part: any, hidden: boolean) => {
    if (
      hidden &&
      !(await prompt({
        title: `Hide "${part.title}"?`,
        description: "The part leaves the buyer's page with its steps, questions and prices. Nothing is deleted.",
        confirmText: "Hide",
        variant: "confirmation",
      }))
    ) {
      return
    }
    save.mutate(
      { partId: part.id, body: { hidden } },
      {
        onSuccess: () => toast.success(hidden ? "Hidden from the buyer" : "The buyer sees this part again"),
        onError: (e) => toast.error(e.message),
      }
    )
  }

  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Parts of {o.title}</Heading>
        {o.order && (
          <Text size="small" className="text-ui-fg-subtle">
            {o.order.quantity} pieces · {o.order.currency_code.toUpperCase()} {range(o.order.total_low, o.order.total_high)}
            {o.order.gst_rate ? ` with ${o.order.gst_rate}% GST` : " before tax"}
            {o.order.complete ? "" : `, so far (to confirm: ${o.order.pending.join(", ")})`}
          </Text>
        )}
      </div>
      {o.parts.map((p: any) => {
        const priced = o.order?.parts.find((x: any) => x.part_id === p.id)
        return (
          <div key={p.id} className="flex items-start justify-between gap-x-4 px-6 py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2">
                <Text size="small" weight="plus">
                  {p.quantity} × {p.title}
                </Text>
                {p.hidden && (
                  <Badge size="2xsmall" color="orange">
                    Hidden from the buyer
                  </Badge>
                )}
              </div>
              <Text size="small" className="text-ui-fg-subtle">
                {[
                  p.size,
                  p.min_quantity ? `the buyer may choose ${p.min_quantity} or more` : null,
                  priced ? (priced.complete ? range(priced.total_low, priced.total_high) : "price to confirm") : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </div>
            <ActionMenu
              groups={[
                {
                  actions: [
                    {
                      icon: <PencilSquare />,
                      label: "Edit part",
                      disabled: locked,
                      disabledTooltip: tooltip,
                      onClick: () => onEdit({ optionId: o.id, styleTitle: o.title, part: p }),
                    },
                    {
                      icon: p.hidden ? <Eye /> : <EyeSlash />,
                      label: p.hidden ? "Show to the buyer" : "Hide from the buyer",
                      disabled: locked || save.isPending,
                      disabledTooltip: tooltip,
                      onClick: () => setHidden(p, !p.hidden),
                    },
                  ],
                },
              ]}
            />
          </div>
        )
      })}
    </Container>
  )
}

const EMPTY = { title: "", quantity: "", size: "", canChange: false, min: "", weight: "", hsn: "", handmade: false }

export const PartDrawer = ({ briefId, target, onClose }: { briefId: string; target: PartTarget | null; onClose: () => void }) => {
  const part = target?.part
  const save = useSaveBriefPart(briefId)
  const [f, setF] = useState(EMPTY)

  useEffect(() => {
    if (!target) return
    setF(
      part
        ? {
            title: part.title,
            quantity: String(part.staff_quantity ?? part.quantity),
            size: part.size ?? "",
            canChange: part.min_quantity != null,
            min: String(part.min_quantity ?? ""),
            weight: String(part.unit_weight_grams ?? ""),
            hsn: part.hs_code ?? "",
            handmade: !!part.handmade_shawl,
          }
        : EMPTY
    )
  }, [target])

  const quantity = wholeNumber(f.quantity)
  const min = f.canChange ? wholeNumber(f.min) : null
  const tooLow = quantity != null && min != null && min > quantity
  const weight = wholeNumber(f.weight)
  const weightOk = !f.weight.trim() || weight != null
  const hsnOk = !f.hsn.trim() || /^\d{4,8}$/.test(f.hsn.trim())
  const valid = weightOk && hsnOk && !!f.title.trim() && quantity != null && (!f.canChange || (min != null && !tooLow))

  const submit = () =>
    save.mutate(
      {
        partId: part?.id,
        optionId: target!.optionId,
        body: {
          title: f.title.trim(),
          quantity,
          min_quantity: min,
          size: f.size.trim() || null,
          unit_weight_grams: weight,
          hs_code: f.hsn.trim() || null,
          handmade_shawl: f.handmade,
        },
      },
      {
        onSuccess: () => {
          toast.success(part ? "Part changed" : "Part added", part ? undefined : { description: "Now put its steps and questions in it." })
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )

  return (
    <Drawer open={!!target} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{part ? "Edit part" : `Add a part to ${target?.styleTitle ?? ""}`}</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Text size="small" className="text-ui-fg-subtle">
            One kind of piece, with its own colours and total. The buyer's answers stay; nothing is sent.
          </Text>
          <Field id="part-title" label="What it is">
            <Input id="part-title" size="small" value={f.title} placeholder="Plain stoles" onChange={(e) => setF({ ...f, title: e.target.value })} />
          </Field>
          <Field id="part-quantity" label="Pieces">
            <Input
              id="part-quantity"
              size="small"
              inputMode="numeric"
              value={f.quantity}
              onChange={(e) => setF({ ...f, quantity: e.target.value })}
            />
          </Field>
          <Field id="part-size" label="Size (optional)">
            <Input id="part-size" size="small" value={f.size} placeholder="70 x 200 cm" onChange={(e) => setF({ ...f, size: e.target.value })} />
          </Field>
          <div className="flex items-start gap-x-3">
            <Switch
              id="part-can-change"
              className="shrink-0"
              checked={f.canChange}
              onCheckedChange={(canChange) => setF({ ...f, canChange, min: f.min || f.quantity })}
            />
            <Label htmlFor="part-can-change" size="small" weight="plus">
              The buyer can change the number of pieces
            </Label>
          </div>
          {f.canChange && (
            <Field id="part-min" label="The least they can choose">
              <Input id="part-min" size="small" inputMode="numeric" aria-invalid={tooLow} value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
            </Field>
          )}
          <Text size="small" weight="plus" className="border-t pt-4">
            For the quote. The buyer does not see these.
          </Text>
          <div className="grid grid-cols-2 gap-x-4">
            <Field id="part-weight" label="Weight of one (grams)">
              <Input id="part-weight" size="small" inputMode="numeric" aria-invalid={!weightOk} value={f.weight} onChange={(e) => setF({ ...f, weight: e.target.value })} />
            </Field>
            <Field id="part-hsn" label="HSN">
              <Input id="part-hsn" size="small" inputMode="numeric" aria-invalid={!hsnOk} value={f.hsn} onChange={(e) => setF({ ...f, hsn: e.target.value })} />
            </Field>
          </div>
          <div className="flex items-start gap-x-3">
            <Switch id="part-handmade" className="shrink-0" checked={f.handmade} onCheckedChange={(handmade) => setF({ ...f, handmade })} />
            <Label htmlFor="part-handmade" size="small" weight="plus">
              Handmade shawl (5% GST at any price)
            </Label>
          </div>
        </Drawer.Body>
        <DrawerFooter label={part ? "Save" : "Add part"} pending={save.isPending} disabled={!valid} onClick={submit} />
      </Drawer.Content>
    </Drawer>
  )
}

/** Which part a step is for, and whether it counts per piece or once. */
export const StepPartDrawer = ({ briefId, target, onClose }: { briefId: string; target: StepTarget | null; onClose: () => void }) => {
  const step = target?.step
  const save = useUpdateBriefStep(briefId)
  const [f, setF] = useState({ part: ALL, once: false, each: "1" })

  useEffect(() => {
    if (step) setF({ part: step.part_id ?? ALL, once: !!step.per_order, each: String(step.qty_per_piece ?? 1) })
  }, [target])

  const each = Number(f.each)
  const part = target?.parts.find((p) => p.id === f.part)
  const wasOnce = !!step?.per_order && !f.once && Number(step.qty_per_piece ?? 1) !== 1 && each === Number(step.qty_per_piece)

  const submit = () =>
    save.mutate(
      { stepId: step.id, part_id: f.part === ALL ? null : f.part, per_order: f.once, qty_per_piece: each },
      {
        onSuccess: () => {
          toast.success("Step changed")
          onClose()
        },
        onError: (e) => toast.error(e.message),
      }
    )

  return (
    <Drawer open={!!target} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>{step?.label}: what it counts</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Field label="Part">
            <Select size="small" value={f.part} onValueChange={(p) => setF({ ...f, part: p })}>
              <Select.Trigger aria-label="Part">
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value={ALL}>The whole order</Select.Item>
                {(target?.parts ?? []).map((p) => (
                  <Select.Item key={p.id} value={p.id}>
                    {p.title}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </Field>
          <div className="flex items-start gap-x-3">
            <Switch id="step-once" className="shrink-0" checked={f.once} onCheckedChange={(once) => setF({ ...f, once })} />
            <div>
              <Label htmlFor="step-once" size="small" weight="plus">
                Charged once
              </Label>
              <Text size="small" className="text-ui-fg-subtle">
                {f.once
                  ? "One charge, whatever the number of pieces."
                  : `Counts ${part ? `all ${part.quantity} pieces of ${part.title}` : "every piece in the order"}.`}
              </Text>
            </div>
          </div>
          <Field id="step-each" label={f.once ? "Units in that one charge" : "Units one piece needs"}>
            <Input id="step-each" size="small" inputMode="decimal" value={f.each} onChange={(e) => setF({ ...f, each: e.target.value })} />
          </Field>
          {wasOnce && (
            <Text size="small" className="text-ui-fg-error" role="alert">
              This step had {f.each} units for the whole order. One piece usually needs 1.
            </Text>
          )}
        </Drawer.Body>
        <DrawerFooter label="Save" pending={save.isPending} disabled={!(each > 0)} onClick={submit} />
      </Drawer.Content>
    </Drawer>
  )
}

/** What the quote made from this brief starts with. GST is also shown on the buyer's page. */
export const TermsDrawer = ({ brief, open, onClose }: { brief: AdminBrief; open: boolean; onClose: () => void }) => {
  const save = useUpdateQuoteBrief(brief.id)
  const [f, setF] = useState({ gst: "", deposit: "", trigger: "dispatch" })
  useEffect(() => {
    if (open) setF({ gst: String(brief.gst_rate ?? ""), deposit: String(brief.deposit_pct ?? ""), trigger: brief.balance_trigger ?? "dispatch" })
  }, [open])
  const gst = f.gst.trim() === "" ? null : Number(f.gst)
  const deposit = f.deposit.trim() === "" ? null : Number(f.deposit)
  const gstOk = gst === null || (gst > 0 && gst <= 100)
  const depositOk = deposit === null || (Number.isInteger(deposit) && deposit >= 0 && deposit <= 100)
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Content>
        <Drawer.Header>
          <Drawer.Title>GST and deposit</Drawer.Title>
        </Drawer.Header>
        <Drawer.Body className="flex flex-col gap-y-4 overflow-y-auto">
          <Field id="gst-rate" label="GST in percent">
            <Input id="gst-rate" size="small" inputMode="decimal" aria-invalid={!gstOk} value={f.gst} onChange={(e) => setF({ ...f, gst: e.target.value })} />
            <Text size="small" className="text-ui-fg-subtle">
              Shown as its own line on a style with parts. Leave it empty and the page says tax is added.
            </Text>
          </Field>
          <Field id="deposit-pct" label="Deposit in percent">
            <Input
              id="deposit-pct"
              size="small"
              inputMode="numeric"
              aria-invalid={!depositOk}
              value={f.deposit}
              onChange={(e) => setF({ ...f, deposit: e.target.value })}
            />
            <Text size="small" className="text-ui-fg-subtle">
              Put on the quote. Leave it empty for 30%.
            </Text>
          </Field>
          <Field label="The rest is due">
            <TriggerSelect value={f.trigger} onChange={(trigger) => setF({ ...f, trigger })} />
          </Field>
        </Drawer.Body>
        <DrawerFooter
          label="Save"
          pending={save.isPending}
          disabled={!gstOk || !depositOk}
          onClick={() =>
            save.mutate(
              { gst_rate: gst, deposit_pct: deposit, balance_trigger: f.trigger },
              {
                onSuccess: () => {
                  toast.success("Saved")
                  onClose()
                },
                onError: (e) => toast.error(e.message),
              }
            )
          }
        />
      </Drawer.Content>
    </Drawer>
  )
}

export const TRIGGER_WORDS: Record<string, string> = {
  dispatch: "Before we ship",
  sample_approved: "When the sample is approved",
  manual: "When we ask for it",
}

export const TriggerSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <Select size="small" value={value} onValueChange={onChange}>
    <Select.Trigger aria-label="The rest is due">
      <Select.Value />
    </Select.Trigger>
    <Select.Content>
      {Object.entries(TRIGGER_WORDS).map(([k, words]) => (
        <Select.Item key={k} value={k}>
          {words}
        </Select.Item>
      ))}
    </Select.Content>
  </Select>
)

export const Field = ({ id, label, children }: { id?: string; label: string; children: React.ReactNode }) => (
  <div className="flex flex-col gap-y-2">
    <Label htmlFor={id} size="small" weight="plus">
      {label}
    </Label>
    {children}
  </div>
)

export const DrawerFooter = ({ label, pending, disabled, onClick }: { label: string; pending: boolean; disabled: boolean; onClick: () => void }) => (
  <Drawer.Footer>
    <Drawer.Close asChild>
      <Button variant="secondary" size="small">
        Cancel
      </Button>
    </Drawer.Close>
    <Button size="small" isLoading={pending} disabled={disabled} onClick={onClick}>
      {label}
    </Button>
  </Drawer.Footer>
)
