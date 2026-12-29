import {
  Badge,
  Button,
  FocusModal,
  Input,
  Select,
  StatusBadge,
  Text,
  Textarea,
  clx,
  toast,
  usePrompt,
} from "@medusajs/ui"
import { useEffect, useState } from "react"
import { PartnerDesign } from "../../hooks/api/partner-designs"
import { useMediaQuery } from "../../hooks/use-media-query"
import { buildConsumptionsPayload, type ConsumptionFormRow } from "../../lib/completion-consumptions"
import { planCompletionOutput } from "../../lib/completion-output"
import {
  comboKey,
  comboLabel,
  initialSplit,
  planSplit,
  splitAxes,
  splitCombos,
} from "../../lib/completion-split"
import {
  COMPLETION_STEPS,
  completionStepNav,
  showCompletionSection,
  type CompletionStepKey,
} from "../../lib/completion-steps"
import { money } from "../../lib/payment-submission-money"
import { runCostCurrency } from "../../lib/run-formatting"
import { isProducerJob, offeredPay, payForGood } from "../../lib/run-pay"
import { resolveRunMaterialOptions } from "../../lib/run-materials"

export const UNIT_OPTIONS = [
  { value: "Meter", label: "Meter" },
  { value: "Yard", label: "Yard" },
  { value: "Kilogram", label: "Kilogram" },
  { value: "Gram", label: "Gram" },
  { value: "Piece", label: "Piece" },
  { value: "Roll", label: "Roll" },
  { value: "Other", label: "Other" },
]

type ConsumptionEntry = ConsumptionFormRow

export const REJECTION_REASONS = [
  { value: "stitching_defect", label: "Stitching defect" },
  { value: "fabric_flaw", label: "Fabric flaw" },
  { value: "color_mismatch", label: "Color mismatch" },
  { value: "sizing_error", label: "Sizing error" },
  { value: "print_defect", label: "Print defect" },
  { value: "material_damage", label: "Material damage" },
  { value: "quality_below_standard", label: "Quality below standard" },
  { value: "other", label: "Other" },
]

export const CompleteRunForm = ({
  run,
  design,
  onComplete,
  open,
  onOpenChange,
  isLoading,
  isSample,
  existingConsumptionCount,
  title,
}: {
  run: any
  design: PartnerDesign
  onComplete: (body: any) => Promise<void>
  open: boolean
  onOpenChange: (open: boolean) => void
  isLoading: boolean
  isSample: boolean
  existingConsumptionCount: number
  /** #2357 — "Complete 2 of 3 · Robe" when walking several designs. */
  title?: string
}) => {
  // Only what THIS run was assigned. Falls back to the design's full bill of
  // materials when the run carries no allocation — which is every run made
  // before assignments could carry materials.
  const { options: inventoryItems, constrained: materialsConstrained } =
    resolveRunMaterialOptions(run, design)
  const tasks = run.tasks || []
  const pendingTasks = tasks.filter(
    (t: any) => t.status !== "completed" && t.status !== "cancelled"
  )
  const prompt = usePrompt()
  const runQuantity = run.quantity || 1

  // #2440 — on a phone, one step per screen (the long single page bled past
  // the screen edge). Desktop keeps every section visible at once.
  const stepped = useMediaQuery("(max-width: 767px)")
  const [stepIndex, setStepIndex] = useState(0)
  useEffect(() => {
    if (open) setStepIndex(0)
  }, [open])
  const nav = completionStepNav(stepIndex)
  const show = (section: CompletionStepKey) =>
    showCompletionSection(section, stepped, stepIndex)

  // ── Step 1: Output ──
  const [producedQty, setProducedQty] = useState(String(runQuantity))
  const [rejectedQty, setRejectedQty] = useState("")
  const [rejectionReason, setRejectionReason] = useState("")
  const [rejectionNotes, setRejectionNotes] = useState("")
  /**
   * #1271 — what happened to units that were neither made nor rejected.
   * The backend allows a genuine shortfall, but only with `allow_shortfall`
   * AND a written explanation; without a control for it the only way past the
   * gate was to inflate `produced_quantity`, which is what the gate exists to
   * prevent.
   */
  const [shortfallReason, setShortfallReason] = useState("")

  /**
   * #2271 — which sizes/colours were made. Only asked when the run is for
   * several; pre-filled from the run's plan when that adds up.
   */
  const axes = splitAxes(run)
  const [splitValues, setSplitValues] = useState<Record<string, string>>(() =>
    initialSplit(run, axes, runQuantity)
  )

  /**
   * ── Step 2: Cost ──
   *
   * 🔴 Starts UNSET, not "total". It used to default to "total" with that
   * button highlighted, so a partner typing their PER-PIECE rate produced a run
   * labelled `cost_type: "total"` — and the payout billed it once: ₹850 for
   * nine garments, with nothing erroring and the number looking plausible.
   * The two readings differ by a factor of the run quantity, so there is no
   * safe default; the backend now refuses a cost with no type. (#1554)
   */
  const [costType, setCostType] = useState<"per_unit" | "total" | null>(null)
  const [partnerEstimate, setPartnerEstimate] = useState("")

  // ── Step 3: Additional materials ──
  // Only the setter is used (the Select below opens the form); the value is
  // never read, so it is not bound.
  const [, setShowMaterialForm] = useState(false)
  const [consumptions, setConsumptions] = useState<ConsumptionEntry[]>([])

  const addConsumptionItem = (itemId: string) => {
    if (consumptions.some((c) => c.inventory_item_id === itemId)) return
    setConsumptions((prev) => [...prev, {
      inventory_item_id: itemId,
      quantity: "",
      unit_cost: "",
      unit_of_measure: "Meter",
      notes: "",
    }])
  }

  const removeConsumptionItem = (idx: number) => {
    setConsumptions((prev) => prev.filter((_, i) => i !== idx))
  }

  // Items not yet added to the form
  const availableItems = inventoryItems.filter(
    (item: any) => !consumptions.some((c) => c.inventory_item_id === item.id)
  )

  // ── Step 4: Notes ──
  const [completionNotes, setCompletionNotes] = useState("")

  // Derived values
  const produced = parseFloat(producedQty) || 0
  const rejected = parseFloat(rejectedQty) || 0
  const yieldPct = runQuantity > 0 ? Math.round((produced / runQuantity) * 100) : 0
  // Rejects are output too — output that failed. Anything left over is
  // unaccounted for, and the completion gate refuses it unless it is declared.
  const outputPlan = planCompletionOutput({
    ordered: runQuantity,
    produced,
    rejected,
    shortfallReason,
  })
  const unaccounted = outputPlan.unaccounted
  // What stocking banks: the good pieces (runGoodQuantity on the backend).
  // Rejects are reported beside them, never subtracted from them.
  const toStock = Math.max(0, produced)
  const split = planSplit(axes, splitValues, toStock)
  const costValue = parseFloat(partnerEstimate) || 0
  // Paid for the good pieces, never more than were ordered: the payout's own
  // rule (`runPayableOffer` on the backend, #3095).
  const costUnits = runQuantity > 0 ? runQuantity : 1
  const paidUnits = Math.min(produced, costUnits)
  const totalCost = costType === "per_unit"
    ? payForGood({ cost: costValue, costType, ordered: costUnits, good: produced })
    : costValue
  const perUnitCost = costType === "total" && costUnits > 0 ? Math.round(costValue / costUnits * 100) / 100 : costValue

  const updateConsumption = (idx: number, field: keyof ConsumptionEntry, value: string) => {
    setConsumptions((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, [field]: value } : c))
    )
  }

  // A producer's accepted estimate already carries the price: the server keeps
  // it whatever is typed here, so it is shown instead of asked for.
  const agreed = isProducerJob(run) ? offeredPay(run) : null
  const agreedPay = agreed
    ? payForGood({ cost: agreed.total, costType: "total", ordered: costUnits, good: produced, perPieceShare: true })
    : 0

  const buildBody = () => {
    // quantity_basis "total": the form asks what was consumed during this run.
    const validConsumptions = buildConsumptionsPayload(consumptions)

    // A cost with no type is refused by the backend (#1554) — say so here
    // rather than letting the partner submit and read a 400. The two readings
    // differ by the run quantity, so neither can be assumed.
    if (costValue > 0 && !costType) {
      toast.error("Choose whether the cost is per piece or for the whole run")
      return
    }

    const body: any = {
      produced_quantity: produced,
    }
    if (rejected > 0) {
      body.rejected_quantity = rejected
      if (rejectionReason) body.rejection_reason = rejectionReason
      if (rejectionNotes.trim()) body.rejection_notes = rejectionNotes.trim()
    }
    if (costValue > 0) {
      body.partner_cost_estimate = costValue
      body.cost_type = costType
    }
    if (validConsumptions.length > 0) body.consumptions = validConsumptions

    // The shortfall explanation rides in `notes` — that is the field the gate
    // reads, and it keeps the reason with the completion rather than in a
    // side channel nobody looks at.
    const noteParts = [outputPlan.noteLine || "", completionNotes.trim()].filter(
      Boolean
    )

    if (noteParts.length) body.notes = noteParts.join("\n")
    if (outputPlan.allowShortfall) body.allow_shortfall = true
    if (split.needed) body.produced_output = split.lines

    return body
  }

  /**
   * The output checks, shared by Submit and by "Next" on a phone — a partner
   * should hear the sizes don't add up on the output step, not two screens
   * later. Returns false (after a toast) when the output can't go forward.
   */
  const checkOutput = () => {
    // Mirror the backend gate so the partner gets a control, not a 400 telling
    // them to do something the form could not express (#1271).
    if (outputPlan.needsReason) {
      toast.error(
        `${unaccounted} piece${unaccounted !== 1 ? "s" : ""} unaccounted for`,
        {
          description:
            "Say what happened to them: count them as failed, or write the reason in the box. Don't raise the good count to cover them.",
        }
      )
      return false
    }

    if (rejected > 0 && !rejectionReason) {
      toast.error("Choose why the pieces failed")
      return false
    }

    if (split.needed && !split.ok) {
      toast.error("Sizes don't add up", {
        description: `The sizes you entered add up to ${split.total}, but ${split.target} piece${split.target !== 1 ? "s are" : " is"} going to stock. Say how many of each were made.`,
      })
      return false
    }

    return true
  }

  const goNext = () => {
    if (nav.step.key === "output" && !checkOutput()) return
    setStepIndex(nav.next)
  }

  const handleSubmit = async () => {
    if (!checkOutput()) {
      if (stepped) setStepIndex(0)
      return
    }

    const body = buildBody()
    if (!body) return

    // Warn if no cost data
    if (!costValue && !isSample && !agreed) {
      const confirmed = await prompt({
        title: "Complete without a cost estimate?",
        description: "No production cost entered. This helps with pricing and margin tracking.",
        confirmText: "Complete Anyway",
        cancelText: "Go Back",
      })
      if (!confirmed) return
    }

    // Sample runs: stricter — warn if no cost AND no materials
    if (isSample && !costValue && !agreed && existingConsumptionCount === 0 && !body.consumptions?.length) {
      const confirmed = await prompt({
        title: "Complete sample without cost or material data?",
        description: "Sample runs need this data for cost estimation. Are you sure?",
        confirmText: "Complete Anyway",
        cancelText: "Go Back",
      })
      if (!confirmed) return
    }

    await onComplete(body)
  }

  return (
    <FocusModal open={open} onOpenChange={onOpenChange}>
      <FocusModal.Content>
        <FocusModal.Header>
          <FocusModal.Title>{title ?? "Complete Production Run"}</FocusModal.Title>
          <FocusModal.Description>
            {runQuantity} piece{runQuantity !== 1 ? "s" : ""} ordered
            {isSample ? " · Sample run" : ""}
            {stepped
              ? ` · Step ${nav.index + 1} of ${COMPLETION_STEPS.length}: ${nav.step.label}`
              : ""}
          </FocusModal.Description>
        </FocusModal.Header>
        <FocusModal.Body className="flex flex-col items-center overflow-y-auto overflow-x-hidden py-6">
          <div className="flex w-full min-w-0 max-w-2xl flex-col gap-y-4 px-4">
      {stepped && (
        <div className="flex gap-1.5" aria-hidden>
          {COMPLETION_STEPS.map((s, i) => (
            <div
              key={s.key}
              className={clx(
                "h-1 flex-1 rounded-full",
                i <= nav.index ? "bg-ui-fg-interactive" : "bg-ui-border-base"
              )}
            />
          ))}
        </div>
      )}

      {show("output") && pendingTasks.length > 0 && (
        <div className="rounded-xl border border-ui-border-base bg-ui-bg-base px-4 py-3 mb-4">
          <Text size="small" weight="plus" className="text-ui-fg-subtle mb-1">
            {pendingTasks.length} pending task(s) will be marked as done
          </Text>
          <div className="flex flex-col gap-y-0.5">
            {pendingTasks.map((t: any) => (
              <Text key={t.id} size="xsmall" className="text-ui-fg-muted">
                &bull; {t.title || t.id}
              </Text>
            ))}
          </div>
        </div>
      )}

      {/* ── Step 1: Output ── */}
      {show("output") && (
      <div className="rounded-xl border border-ui-border-base bg-ui-bg-base px-4 py-4 mb-4">
        <Text size="small" weight="plus" className="mb-3">Output</Text>
        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0">
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">
              Good pieces
            </Text>
            <Input
              type="number"
              min="0"
              max={runQuantity}
              step="1"
              aria-label="Good pieces"
              value={producedQty}
              onChange={(e) => setProducedQty(e.target.value)}
            />
          </div>
          <div className="min-w-0">
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">
              Failed pieces
            </Text>
            <Input
              type="number"
              min="0"
              step="1"
              placeholder="0"
              aria-label="Failed pieces"
              value={rejectedQty}
              onChange={(e) => setRejectedQty(e.target.value)}
            />
          </div>
        </div>

        {/* Yield indicator */}
        {produced + rejected > 0 && (
          <div className="flex flex-wrap items-center gap-3 mt-3 pt-3 border-t border-ui-border-base">
            <StatusBadge color={yieldPct >= 90 ? "green" : yieldPct >= 70 ? "orange" : "red"}>
              {yieldPct}% yield
            </StatusBadge>
            <Text size="xsmall" className="text-ui-fg-muted">
              {produced + rejected} made: {produced} good
              {rejected > 0 ? `, ${rejected} failed` : ""} · {runQuantity} ordered
            </Text>
          </div>
        )}

        {/*
          #1271 — the missing units. The form used to fill the rejected field
          with the remainder automatically, which recorded units that were
          never made as units that FAILED, and left a partner whose shortfall
          was something else (fabric ran out, order cut short) with no way
          through the completion gate except inflating the produced count.
        */}
        {unaccounted > 0 && (
          <div className="mt-3 pt-3 border-t border-ui-border-base">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
              <Text size="xsmall" weight="plus" className="text-ui-tag-orange-text">
                {unaccounted} piece{unaccounted !== 1 ? "s" : ""} not accounted for
              </Text>
              <Button
                type="button"
                size="small"
                variant="secondary"
                onClick={() => {
                  setRejectedQty(String(rejected + unaccounted))
                  setShortfallReason("")
                }}
              >
                They failed
              </Button>
            </div>
            <Text size="xsmall" className="text-ui-fg-subtle mb-1">
              If they were made but not good, count them as failed. Otherwise say
              what happened.
            </Text>
            <Textarea
              rows={2}
              placeholder="e.g. fabric ran out after 8 pieces — remaining 2 not cut"
              value={shortfallReason}
              onChange={(e) => setShortfallReason(e.target.value)}
            />
          </div>
        )}

        {/* Rejection details */}
        {rejected > 0 && (
          <div className="mt-3 pt-3 border-t border-ui-border-base">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <Text size="xsmall" className="text-ui-fg-subtle mb-1">Why they failed</Text>
                <Select value={rejectionReason} onValueChange={setRejectionReason}>
                  <Select.Trigger>
                    <Select.Value placeholder="Choose" />
                  </Select.Trigger>
                  <Select.Content>
                    {REJECTION_REASONS.map((r) => (
                      <Select.Item key={r.value} value={r.value}>{r.label}</Select.Item>
                    ))}
                  </Select.Content>
                </Select>
              </div>
              <div className="min-w-0">
                <Text size="xsmall" className="text-ui-fg-subtle mb-1">Details (optional)</Text>
                <Input
                  placeholder="e.g. thread pull on collar"
                  value={rejectionNotes}
                  onChange={(e) => setRejectionNotes(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      )}

      {/* ── Step 1b: which sizes/colours (#2271) ── */}
      {show("output") && split.needed && (
        <div className="rounded-xl border border-ui-border-base bg-ui-bg-base px-4 py-4 mb-4">
          <Text size="small" weight="plus" className="mb-1">What was made</Text>
          <Text size="xsmall" className="text-ui-fg-subtle mb-3">
            This run is for{" "}
            {[
              axes.sizes.length > 1 ? `sizes ${axes.sizes.join(", ")}` : null,
              axes.colors.length > 1 ? `colours ${axes.colors.join(", ")}` : null,
            ]
              .filter(Boolean)
              .join(" and ")}
            . Say how many of each are going to stock, so they're recorded as the right size.
          </Text>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {splitCombos(axes).map((c) => {
              const key = comboKey(c.size_label, c.color)
              return (
                <div key={key} className="min-w-0">
                  <Text size="xsmall" className="text-ui-fg-subtle mb-1 break-words">
                    {comboLabel(c)}
                  </Text>
                  <Input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="0"
                    value={splitValues[key] ?? ""}
                    onChange={(e) =>
                      setSplitValues((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                  />
                </div>
              )
            })}
          </div>
          <Text
            size="xsmall"
            className={clx(
              "mt-3",
              split.ok ? "text-ui-fg-muted" : "text-ui-tag-orange-text"
            )}
          >
            {split.total} of {split.target} piece{split.target !== 1 ? "s" : ""} going to stock
          </Text>
        </div>
      )}

      {show("cost") && agreed ? (
        <div className="rounded-xl border border-ui-border-base bg-ui-bg-base px-4 py-4 mb-4">
          <Text size="small" weight="plus" className="mb-1">Your pay</Text>
          <Text size="small">{money(agreedPay, runCostCurrency(run, design as any))}</Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {money(agreed.total, runCostCurrency(run, design as any))} was agreed for {costUnits} piece
            {costUnits !== 1 ? "s" : ""}. You are paid for the good ones: {paidUnits}.
          </Text>
        </div>
      ) : null}

      {/* ── Step 2: Cost ── (a phone shows it last, with the notes) */}
      {show("cost") && !agreed && (
      <div className="rounded-xl border border-ui-border-base bg-ui-bg-base px-4 py-4 mb-4">
        <Text size="small" weight="plus" className="mb-1">
          Your production cost
          {isSample && <span className="text-ui-fg-error ml-1">*</span>}
        </Text>
        <Text size="xsmall" className="text-ui-fg-subtle mb-3">
          {isSample
            ? "Your charge for producing this sample. This feeds directly into pricing."
            : "Your charge for this production run (labor, overheads, margin)."
          }
        </Text>

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 max-w-[200px]">
            <Input
              type="number"
              step="0.01"
              min="0"
              placeholder="0.00"
              value={partnerEstimate}
              onChange={(e) => setPartnerEstimate(e.target.value)}
            />
          </div>
          <div className="flex rounded-lg border border-ui-border-base overflow-hidden">
            <button
              type="button"
              className={clx(
                "px-3 py-2 text-xs transition-colors",
                costType === "per_unit"
                  ? "bg-ui-bg-interactive text-ui-fg-on-color"
                  : "bg-ui-bg-base text-ui-fg-subtle hover:bg-ui-bg-base-hover"
              )}
              onClick={() => setCostType("per_unit")}
            >
              Per piece
            </button>
            <button
              type="button"
              className={clx(
                "px-3 py-2 text-xs transition-colors border-l border-ui-border-base",
                costType === "total"
                  ? "bg-ui-bg-interactive text-ui-fg-on-color"
                  : "bg-ui-bg-base text-ui-fg-subtle hover:bg-ui-bg-base-hover"
              )}
              onClick={() => setCostType("total")}
            >
              Total
            </button>
          </div>
        </div>

        {/* What this run will actually pay.
            Good pieces, never more than ordered: the payout's own figure. */}
        {costValue > 0 && costType && (
          <div className="flex items-center gap-3 mt-3 pt-3 border-t border-ui-border-base">
            <Text size="xsmall" className="text-ui-fg-muted break-words">
              {(() => {
                const cur = (runCostCurrency(run, design as any) || "").toUpperCase()
                const prefix = cur ? `${cur} ` : ""
                return costType === "per_unit"
                  ? `${prefix}${costValue} × ${paidUnits} good = ${prefix}${totalCost} total`
                  : `${prefix}${totalCost} total · ${prefix}${perUnitCost} per piece of ${costUnits}`
              })()}
            </Text>
          </div>
        )}

        {/* The unchosen state is a real state, and silence about it is how the
            per-piece rate got billed once. */}
        {costValue > 0 && !costType && (
          <div className="flex items-center gap-3 mt-3 pt-3 border-t border-ui-border-base">
            <Text size="xsmall" className="text-ui-fg-error">
              Is that per piece, or for all {costUnits}? The two are paid very
              differently.
            </Text>
          </div>
        )}
      </div>

      )}

      {/* ── Step 3: Materials ── */}
      {show("materials") && (
      <div className="rounded-xl border border-ui-border-base bg-ui-bg-base px-4 py-4 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <Text size="small" weight="plus">
            Materials
            {isSample && <span className="text-ui-fg-error ml-1">*</span>}
          </Text>
          {existingConsumptionCount > 0 && (
            <Badge size="2xsmall" color="green">
              {existingConsumptionCount} already logged
            </Badge>
          )}
        </div>

        {materialsConstrained && (
          <Text size="xsmall" className="text-ui-fg-subtle mb-2 break-words">
            This run was assigned specific materials
            {inventoryItems.some((i) => i.planned_quantity != null)
              ? ` — ${inventoryItems
                  .filter((i) => i.planned_quantity != null)
                  .map((i) => `${i.title || i.sku || i.id}: ${i.planned_quantity}`)
                  .join(", ")}`
              : ""}
            . Only these can be logged against it.
          </Text>
        )}

        {existingConsumptionCount > 0 ? (
          <Text size="xsmall" className="text-ui-fg-subtle mb-3">
            {existingConsumptionCount} material entry(ies) were logged during production.
            {inventoryItems.length > 0 ? " Add more below if needed." : ""}
          </Text>
        ) : (
          <Text size="xsmall" className="text-ui-fg-subtle mb-3">
            {isSample
              ? "No materials logged yet. Record what was consumed — this data is critical for cost estimation."
              : "Log materials consumed during this run (optional)."
            }
          </Text>
        )}

        {/* Added items */}
        {consumptions.length > 0 && (
          <div className="flex flex-col gap-3 mt-3">
            {consumptions.map((entry, idx) => {
              const item = inventoryItems.find((i: any) => i.id === entry.inventory_item_id)
              const label = item?.title || item?.sku || entry.inventory_item_id
              return (
                <div key={entry.inventory_item_id} className="min-w-0 rounded-lg border border-ui-border-base p-3">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <Text size="xsmall" weight="plus" className="min-w-0 break-words">{label}</Text>
                    <Button variant="transparent" size="small" className="shrink-0" onClick={() => removeConsumptionItem(idx)}>
                      Remove
                    </Button>
                  </div>
                  {item?.note && (
                    <Text size="xsmall" className="text-ui-fg-subtle mb-2 break-words">
                      {item.note}
                    </Text>
                  )}
                  <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                    <div className="min-w-0">
                      <Text size="xsmall" className="text-ui-fg-subtle mb-1">Qty</Text>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0"
                        value={entry.quantity}
                        onChange={(e) => updateConsumption(idx, "quantity", e.target.value)}
                      />
                    </div>
                    <div className="min-w-0">
                      <Text size="xsmall" className="text-ui-fg-subtle mb-1">Cost/unit</Text>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Optional"
                        value={entry.unit_cost}
                        onChange={(e) => updateConsumption(idx, "unit_cost", e.target.value)}
                      />
                    </div>
                    <div className="min-w-0">
                      <Text size="xsmall" className="text-ui-fg-subtle mb-1">Unit</Text>
                      <Select value={entry.unit_of_measure} onValueChange={(v) => updateConsumption(idx, "unit_of_measure", v)}>
                        <Select.Trigger><Select.Value /></Select.Trigger>
                        <Select.Content>
                          {UNIT_OPTIONS.map((o) => (
                            <Select.Item key={o.value} value={o.value}>{o.label}</Select.Item>
                          ))}
                        </Select.Content>
                      </Select>
                    </div>
                    <div className="min-w-0">
                      <Text size="xsmall" className="text-ui-fg-subtle mb-1">Notes</Text>
                      <Input
                        placeholder="Optional"
                        value={entry.notes}
                        onChange={(e) => updateConsumption(idx, "notes", e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Add item selector */}
        {availableItems.length > 0 && (
          <div className="mt-3 min-w-0">
            <Select onValueChange={(v) => { addConsumptionItem(v); setShowMaterialForm(true) }}>
              <Select.Trigger className="w-full min-w-0 [&>span]:truncate">
                <Select.Value placeholder="Add an inventory item..." />
              </Select.Trigger>
              <Select.Content className="max-w-[calc(100vw-2rem)]">
                {availableItems.map((item: any) => (
                  <Select.Item key={item.id} value={item.id} className="break-words">
                    {item.title || item.sku || item.id}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </div>
        )}
      </div>

      )}

      {/* ── Step 4: Notes ── (shares the last step with cost on a phone) */}
      {show("cost") && (
      <div className="mb-4">
        <Text size="xsmall" weight="plus" className="text-ui-fg-subtle mb-1">
          Completion notes (optional)
        </Text>
        <Textarea
          placeholder="Quality observations, issues, or feedback for the admin team"
          value={completionNotes}
          onChange={(e) => setCompletionNotes(e.target.value)}
          rows={3}
        />
      </div>
      )}

          </div>
        </FocusModal.Body>
        <FocusModal.Footer>
          {stepped && !nav.isFirst ? (
            <Button variant="secondary" size="small" onClick={() => setStepIndex(nav.prev)} disabled={isLoading}>
              Back
            </Button>
          ) : (
            <Button variant="secondary" size="small" onClick={() => onOpenChange(false)} disabled={isLoading}>
              Cancel
            </Button>
          )}
          {stepped && !nav.isLast ? (
            <Button size="small" onClick={goNext}>
              Next: {COMPLETION_STEPS[nav.next].label}
            </Button>
          ) : (
            <Button size="small" onClick={handleSubmit} isLoading={isLoading}>
              Confirm & Complete
            </Button>
          )}
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  )
}
