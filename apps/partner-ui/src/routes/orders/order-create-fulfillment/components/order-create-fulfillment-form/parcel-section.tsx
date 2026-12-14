import { Button, Input, Label, Text } from "@medusajs/ui"
import { UseFormReturn, useWatch } from "react-hook-form"

import { ParcelField, parcelUnitIssue } from "../../../../../lib/parcel-units"

/**
 * The parcel's weight and box size, asked when the chosen shipping method
 * books a courier for the partner (Delhivery, Shiprocket...). The courier
 * prices and accepts the parcel on these, so a guessed weight is a wrong
 * charge: GOF's swatch set went to Delhivery at an estimated 300 g with no
 * box size (order #189, 2026-12-13).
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
}

export function ParcelSection({ form, knownWeightGrams, weightMissingFor }: Props) {
  const err = form.formState.errors as any
  const required = weightMissingFor.length > 0
  const values = useWatch({ control: form.control, name: "parcel" }) ?? {}
  const issues: Partial<Record<ParcelField, NonNullable<ReturnType<typeof parcelUnitIssue>>>> = {}
  for (const f of ["weight_grams", "length_cm", "width_cm", "height_cm"] as ParcelField[]) {
    const issue = parcelUnitIssue(f, values?.[f])
    if (issue) issues[f] = issue
  }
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
      <div className="grid max-w-xs grid-cols-2 gap-2">
        <Input
          type="number"
          step="any"
          placeholder="Weight (g)"
          aria-label="Parcel weight in grams"
          aria-invalid={!!issues.weight_grams || !!err?.parcel?.weight_grams}
          data-testid="parcel-weight"
          {...form.register("parcel.weight_grams", { valueAsNumber: true })}
        />
      </div>
      {err?.parcel?.weight_grams?.message && !issues.weight_grams && (
        <Text size="small" className="text-ui-fg-error">
          {String(err.parcel.weight_grams.message)}
        </Text>
      )}
      <div className="grid max-w-xs grid-cols-3 gap-2">
        {SIDES.map(([field, placeholder, label]) => (
          <Input
            key={field}
            type="number"
            step="any"
            placeholder={placeholder}
            aria-label={label}
            aria-invalid={!!issues[field]}
            data-testid={`parcel-${field}`}
            {...form.register(`parcel.${field}`, { valueAsNumber: true })}
          />
        ))}
      </div>
      {(Object.entries(issues) as [ParcelField, NonNullable<ReturnType<typeof parcelUnitIssue>>][]).map(([field, issue]) => (
        <div key={field} className="flex flex-wrap items-center gap-2" data-testid={`parcel-unit-error-${field}`}>
          <Text size="small" className="text-ui-fg-error">
            {issue.message}
          </Text>
          <Button
            type="button"
            size="small"
            variant="secondary"
            onClick={() =>
              form.setValue(`parcel.${field}`, issue.suggestion, { shouldDirty: true, shouldValidate: true })
            }
          >
            {issue.suggestionLabel}
          </Button>
        </div>
      ))}
    </div>
  )
}

const SIDES: [Exclude<ParcelField, "weight_grams">, string, string][] = [
  ["length_cm", "L (cm)", "Length in cm"],
  ["width_cm", "W (cm)", "Width in cm"],
  ["height_cm", "H (cm)", "Height in cm"],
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
