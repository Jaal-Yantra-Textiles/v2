import { Input, Label, Text } from "@medusajs/ui"
import { UseFormReturn } from "react-hook-form"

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
          min={1}
          placeholder="Weight (g)"
          aria-label="Parcel weight in grams"
          data-testid="parcel-weight"
          {...form.register("parcel.weight_grams", { valueAsNumber: true })}
        />
      </div>
      {err?.parcel?.weight_grams?.message && (
        <Text size="small" className="text-ui-fg-error">
          {String(err.parcel.weight_grams.message)}
        </Text>
      )}
      <div className="grid max-w-xs grid-cols-3 gap-2">
        <Input type="number" min={1} placeholder="L (cm)" aria-label="Length in cm" {...form.register("parcel.length_cm", { valueAsNumber: true })} />
        <Input type="number" min={1} placeholder="W (cm)" aria-label="Width in cm" {...form.register("parcel.width_cm", { valueAsNumber: true })} />
        <Input type="number" min={1} placeholder="H (cm)" aria-label="Height in cm" {...form.register("parcel.height_cm", { valueAsNumber: true })} />
      </div>
    </div>
  )
}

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
