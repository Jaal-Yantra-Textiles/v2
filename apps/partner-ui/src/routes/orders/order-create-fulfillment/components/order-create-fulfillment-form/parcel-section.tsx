import { Button, Input, Label, Text } from "@medusajs/ui"
import { UseFormReturn, useWatch } from "react-hook-form"

import { ParcelField, ParcelUnitIssue, isSmallFlatParcel, parcelUnitIssues } from "../../../../../lib/parcel-units"

/**
 * The parcel's weight and box size, asked when the chosen shipping method
 * books a courier for the partner (Delhivery, Shiprocket...). The courier
 * prices and accepts the parcel on these, so a guessed weight is a wrong
 * charge: Neelkala's swatch set went to Delhivery at an estimated 300 g with no
 * box size (order #5026, 2026-12-13).
 *
 * Weight is REQUIRED when any product in the box has no weight of its own, or
 * only an estimated one; otherwise it is prefilled from the products.
 */
type Props = {
  form: UseFormReturn<any>
  /** Sum of the products' own weights in grams, when every one has a real weight. */
  knownWeightGrams: number | null
  /** Products in the box with no weight or only an estimate. */
  weightMissingFor: string[]
  /** Switches the form to the partner's own (self-ship) method, when there is one. */
  onSwitchToSelfShip?: () => void
}

export function ParcelSection({ form, knownWeightGrams, weightMissingFor, onSwitchToSelfShip }: Props) {
  const err = form.formState.errors as any
  const required = weightMissingFor.length > 0
  const values = useWatch({ control: form.control, name: "parcel" }) ?? {}
  const issues = parcelUnitIssues(values)
  return (
    <div className="flex flex-col gap-y-2 pt-8" data-testid="fulfillment-parcel">
      <Label size="small" weight="plus">
        Parcel{required ? " (weight needed)" : ""}
      </Label>
      <Text size="small" className="text-ui-fg-subtle">
        {required
          ? `The courier prices this parcel on its weight. Weigh the packed box: ${weightMissingFor.join(", ")} ${
              weightMissingFor.length === 1 ? "has" : "have"
            } no weight of ${weightMissingFor.length === 1 ? "its" : "their"} own.`
          : `Weight and box size price the shipment and print on the label. Filled from the products${
              knownWeightGrams ? ` (${knownWeightGrams} g)` : ""
            }; change it if the packed box weighs more.`}
      </Text>
      <div className="grid max-w-sm grid-cols-2 gap-2">
        <UnitInput
          form={form}
          field="weight_grams"
          label="Weight"
          unit="g"
          ariaLabel="Parcel weight in grams"
          testId="parcel-weight"
          invalid={!!issues.weight_grams || !!err?.parcel?.weight_grams}
        />
      </div>
      {err?.parcel?.weight_grams?.message && !issues.weight_grams && (
        <Text size="small" className="text-ui-fg-error">
          {String(err.parcel.weight_grams.message)}
        </Text>
      )}
      <div className="grid max-w-sm grid-cols-3 gap-2">
        {SIDES.map(([field, label, ariaLabel]) => (
          <UnitInput
            key={field}
            form={form}
            field={field}
            label={label}
            unit="cm"
            ariaLabel={ariaLabel}
            testId={`parcel-${field}`}
            invalid={!!issues[field]}
          />
        ))}
      </div>
      {(Object.entries(issues) as [ParcelField, ParcelUnitIssue][]).map(([field, issue]) => (
        <div key={field} className="flex flex-wrap items-center gap-2" data-testid={`parcel-unit-error-${field}`}>
          <Text size="small" className="text-ui-fg-error">
            {issue.message}
          </Text>
          <Button
            type="button"
            size="small"
            variant="secondary"
            onClick={() => {
              form.setValue(`parcel.${field}`, issue.suggestion, { shouldDirty: true })
              // The refused Save left a manual error on this box: the fix clears it.
              form.clearErrors(`parcel.${field}`)
            }}
          >
            {issue.suggestionLabel}
          </Button>
        </div>
      ))}
      {onSwitchToSelfShip && isSmallFlatParcel(values) && (
        <div
          className="bg-ui-bg-subtle shadow-borders-base flex flex-col gap-2 rounded-lg p-3"
          data-testid="parcel-small-self-ship-hint"
        >
          <Text size="small" weight="plus">
            Small envelope? Post it yourself.
          </Text>
          <Text size="small" className="text-ui-fg-subtle">
            A light, flat parcel like this usually costs less at the post office (India Post Speed Post)
            than a courier pickup, and you keep the buyer's shipping fee. Switch to Self-ship, post it,
            then add the tracking number with "Mark as shipped".
          </Text>
          <div>
            <Button type="button" size="small" variant="secondary" onClick={onSwitchToSelfShip}>
              Switch to Self-ship
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * A number box with its unit always visible. The unit used to live only in
 * the placeholder, which vanishes as soon as the partner types: that is how a
 * weight in kilograms went into a grams box (2026-12-15).
 */
function UnitInput(props: {
  form: UseFormReturn<any>
  field: ParcelField
  label: string
  unit: string
  ariaLabel: string
  testId: string
  invalid: boolean
}) {
  return (
    <div className="flex flex-col gap-y-1">
      <Text size="xsmall" className="text-ui-fg-subtle">
        {props.label} ({props.unit === "g" ? "grams" : "cm"})
      </Text>
      <div className="relative">
        <Input
          type="number"
          step="any"
          min={0}
          className="pr-9"
          placeholder={props.label}
          aria-label={props.ariaLabel}
          aria-invalid={props.invalid}
          data-testid={props.testId}
          {...props.form.register(`parcel.${props.field}`, { valueAsNumber: true })}
        />
        <span
          aria-hidden
          className="text-ui-fg-muted txt-compact-small pointer-events-none absolute inset-y-0 right-3 flex items-center"
          data-testid={`${props.testId}-unit`}
        >
          {props.unit}
        </span>
      </div>
    </div>
  )
}

const SIDES: [Exclude<ParcelField, "weight_grams">, string, string][] = [
  ["length_cm", "Length", "Length in cm"],
  ["width_cm", "Width", "Width in cm"],
  ["height_cm", "Height", "Height in cm"],
]

/** What the products say about the box's weight. */
export function productWeights(
  items: { title?: string | null; variant?: { weight?: number | null; metadata?: Record<string, unknown> | null } | null }[],
  quantities: Record<string, number>,
  ids: string[]
): { knownWeightGrams: number | null; weightMissingFor: string[] } {
  let total = 0
  const missing: string[] = []
  items.forEach((item: any, i) => {
    const qty = Number(quantities[ids[i]] ?? 0)
    if (!qty) return
    const w = Number(item?.variant?.weight)
    const estimated = item?.variant?.metadata?.weight_estimated === true
    if (!(w > 0) || estimated) missing.push(item?.title || "an item")
    else total += w * qty
  })
  return { knownWeightGrams: missing.length ? null : total || null, weightMissingFor: missing }
}
