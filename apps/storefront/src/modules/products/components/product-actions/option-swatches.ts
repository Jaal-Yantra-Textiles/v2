import { HttpTypes } from "@medusajs/types"

/**
 * What a buyer sees on each option button: a photo of that colour, a dot of
 * its colour code, or just its name.
 *
 * A colour's hex lives on the option value's `metadata.hex` (set in admin) or,
 * failing that, on any variant carrying that value (`metadata.hex`) — the
 * variant is where a partner's colour is usually recorded.
 *
 * A photo is used only when it tells the colours apart. A product whose
 * variants all share the same gallery (one shot of the whole bundle) would
 * otherwise show the same picture on every button, so a picture that appears
 * under every value is skipped.
 */
export type OptionSwatch = {
  value: string
  hex: string | null
  image: string | null
}

const HEX = /^#([0-9a-fA-F]{6})$/

export const validHex = (value: unknown): string | null =>
  typeof value === "string" && HEX.test(value.trim()) ? value.trim() : null

const variantsWithValue = (
  variants: HttpTypes.StoreProductVariant[],
  optionId: string,
  value: string
) =>
  variants.filter((v) =>
    (v.options ?? []).some(
      (o: any) => (o.option_id ?? o.option?.id) === optionId && o.value === value
    )
  )

const imagesOf = (v: HttpTypes.StoreProductVariant): string[] => {
  const urls = ((v as any).images ?? [])
    .map((i: any) => i?.url)
    .filter((u: unknown): u is string => typeof u === "string" && !!u)
  const thumb = (v as any).thumbnail
  if (typeof thumb === "string" && thumb && !urls.includes(thumb)) urls.unshift(thumb)
  return urls
}

export function optionSwatches(
  option: HttpTypes.StoreProductOption,
  variants: HttpTypes.StoreProductVariant[] = []
): OptionSwatch[] {
  const values = option.values ?? []

  const perValue = values.map((v) => {
    const vs = variantsWithValue(variants, option.id, v.value)
    const images = Array.from(new Set(vs.flatMap(imagesOf)))
    const hex =
      validHex((v as any)?.metadata?.hex) ??
      vs.map((x) => validHex((x as any)?.metadata?.hex)).find(Boolean) ??
      null
    return { value: v.value, hex, images }
  })

  // How many values each picture appears under: one shown under every value
  // tells nothing apart.
  const seen = new Map<string, number>()
  for (const p of perValue) for (const u of p.images) seen.set(u, (seen.get(u) ?? 0) + 1)
  const total = perValue.length

  return perValue.map(({ value, hex, images }) => ({
    value,
    hex,
    image: total > 1 ? images.find((u) => (seen.get(u) ?? 0) < total) ?? null : null,
  }))
}

/** True when the option is worth drawing as tiles rather than plain buttons. */
export const isVisualOption = (swatches: OptionSwatch[]) =>
  swatches.some((s) => s.image || s.hex)

/**
 * Pack sizes folded into one colour.
 *
 * A fabric sold by the metre AND in a pack carries both as values of the one
 * option: "Seafoam" and "Seafoam · 12 m pack". Drawn as-is that is two
 * identical tiles per colour (80 for 40 colours). When EVERY " · "-suffixed
 * value has its plain base among the values, the picker shows one tile per
 * base and a small choice of the suffix ("12 m pack") beside it. Anything
 * that doesn't fit that shape exactly is left alone.
 */
export const PACK_SEP = " · "

export type PackSplit = {
  /** The plain values, one tile each, in their original order. */
  bases: OptionSwatch[]
  /** The suffixes on offer besides the plain one, e.g. ["12 m pack"]. */
  suffixes: string[]
  /** The full option values that exist, to grey out a missing pairing. */
  values: Set<string>
}

export function splitPacks(swatches: OptionSwatch[]): PackSplit | null {
  const values = new Set(swatches.map((s) => s.value))
  const suffixed = swatches.filter((s) => s.value.includes(PACK_SEP))
  if (!suffixed.length) return null
  const suffixes = new Set<string>()
  for (const s of suffixed) {
    const i = s.value.indexOf(PACK_SEP)
    const base = s.value.slice(0, i)
    if (!values.has(base)) return null
    suffixes.add(s.value.slice(i + PACK_SEP.length))
  }
  const bases = swatches.filter((s) => !s.value.includes(PACK_SEP))
  return { bases, suffixes: Array.from(suffixes), values }
}

export const joinPack = (base: string, suffix: string) =>
  suffix ? `${base}${PACK_SEP}${suffix}` : base

/** Splits a selected value back into its base colour and pack suffix. */
export function parsePack(value: string | undefined, split: PackSplit) {
  if (!value) return { base: undefined as string | undefined, suffix: "" }
  for (const suf of split.suffixes) {
    if (value.endsWith(PACK_SEP + suf)) {
      return { base: value.slice(0, -(PACK_SEP + suf).length), suffix: suf }
    }
  }
  return { base: value, suffix: "" }
}
