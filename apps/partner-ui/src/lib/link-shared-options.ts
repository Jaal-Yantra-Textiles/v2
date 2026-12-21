/**
 * Product create: turn the form's options into the create payload's options,
 * LINKING a shared option (Colour, Size…) instead of re-creating it.
 *
 * Shared options are the `is_exclusive: false` rows `GET
 * /partners/option-palettes` lists. Core `createProducts` accepts
 * `{ id, value_ids }` to link one with just the picked values. An option sent
 * as `{ title, values }` instead becomes a private copy with no swatches, which
 * is what every "Colour" made at create used to be.
 *
 * Variants name their option values by option TITLE, so when a typed title
 * ("colour") is linked to the shared one ("Colour") the variant keys are
 * renamed to match, or core would not find the option.
 */

export type SharedOption = {
  id: string
  title: string
  values: Array<{ id: string; value: string }>
}

export type FormOption = { title: string; values: string[] }

export type PayloadOption =
  | { title: string; values: string[] }
  | { id: string; value_ids: string[] }

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase()

/** PURE: the shared option a title names, or null for the partner's own. */
export const findSharedOption = <S extends SharedOption>(
  title: string | null | undefined,
  shared: S[]
): S | null =>
  norm(title) ? shared.find((s) => norm(s.title) === norm(title)) ?? null : null

/**
 * PURE. An option is linked only when EVERY picked value is on the shared
 * option; otherwise it is sent as before (`{ title, values }`), so nothing the
 * partner typed is dropped.
 */
export const linkSharedOptions = <V extends { options?: Record<string, string> }>(
  options: FormOption[],
  variants: V[],
  shared: SharedOption[]
): { options: PayloadOption[]; variants: V[] } => {
  // form title -> the shared option it was linked to
  const linked = new Map<string, SharedOption>()

  const payload = options
    .filter((o) => o.title)
    .map((option): PayloadOption => {
      const match = findSharedOption(option.title, shared)
      if (!match) {
        return option
      }
      const ids = option.values.map(
        (v) => match.values.find((mv) => norm(mv.value) === norm(v))?.id
      )
      if (!ids.length || ids.some((id) => !id)) {
        return option
      }
      linked.set(option.title, match)
      return { id: match.id, value_ids: ids as string[] }
    })

  const outVariants = variants.map((variant) => {
    if (!variant.options) {
      return variant
    }
    const next: Record<string, string> = {}
    for (const [title, value] of Object.entries(variant.options)) {
      const match = linked.get(title)
      if (!match) {
        next[title] = value
        continue
      }
      // The shared option's own spelling, for the title and the value.
      next[match.title] =
        match.values.find((mv) => norm(mv.value) === norm(value))?.value ??
        value
    }
    return { ...variant, options: next }
  })

  return { options: payload, variants: outVariants }
}
