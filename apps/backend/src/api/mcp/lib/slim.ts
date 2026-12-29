/**
 * Short answers for the store lists when the caller did not choose `fields`.
 *
 * The store routes answer with everything a storefront page needs: 20 products
 * were about 440,000 characters, more than an assistant can read at once. These
 * keep what a shopper asks about. `fields` still gets the full route answer,
 * and `get_product` still gives one product in full.
 */
const DESCRIPTION_CHARS = 280
const VARIANTS_PER_PRODUCT = 25

const short = (text: unknown): string | null => {
  if (typeof text !== "string" || !text.trim()) return null
  const t = text.trim()
  return t.length > DESCRIPTION_CHARS
    ? `${t.slice(0, DESCRIPTION_CHARS).trimEnd()}...`
    : t
}

const slimPrice = (v: any) => {
  const p = v?.calculated_price
  if (!p || p.calculated_amount === undefined || p.calculated_amount === null) return {}
  return {
    price: p.calculated_amount,
    currency_code: p.currency_code ?? null,
    ...(p.original_amount && p.original_amount !== p.calculated_amount
      ? { original_price: p.original_amount }
      : {}),
  }
}

const slimVariant = (v: any) => ({
  id: v?.id ?? null,
  title: v?.title ?? null,
  sku: v?.sku ?? null,
  ...slimPrice(v),
  ...(v?.inventory_quantity !== undefined
    ? { inventory_quantity: v.inventory_quantity }
    : {}),
})

const slimProduct = (p: any) => {
  const variants: any[] = Array.isArray(p?.variants) ? p.variants : []
  return {
    id: p?.id ?? null,
    title: p?.title ?? null,
    subtitle: p?.subtitle ?? null,
    handle: p?.handle ?? null,
    description: short(p?.description),
    thumbnail: p?.thumbnail ?? null,
    options: (p?.options ?? []).map((o: any) => ({
      title: o?.title ?? null,
      values: (o?.values ?? []).map((v: any) => v?.value).filter(Boolean),
    })),
    variants: variants.slice(0, VARIANTS_PER_PRODUCT).map(slimVariant),
    ...(variants.length > VARIANTS_PER_PRODUCT
      ? { variants_total: variants.length }
      : {}),
  }
}

const paged = (data: any, key: string, rows: any[]) => ({
  [key]: rows,
  count: data?.count ?? rows.length,
  offset: data?.offset ?? 0,
  limit: data?.limit ?? rows.length,
})

/** Applies `row` to every entry of `key`, unless the caller asked for `fields`. */
const slimList =
  (key: string, row: (r: any) => any) =>
  (data: any, args: Record<string, unknown>) =>
    args.fields || !Array.isArray(data?.[key])
      ? data
      : paged(data, key, data[key].map(row))

export const slimProducts = slimList("products", slimProduct)

export const slimVariants = slimList("variants", (v) => ({
  ...slimVariant(v),
  product: v?.product
    ? { id: v.product.id, title: v.product.title, handle: v.product.handle }
    : null,
}))

const idAndValue = (r: any) => ({ id: r?.id ?? null, value: r?.value ?? null })
export const slimTypes = slimList("product_types", idAndValue)
export const slimTags = slimList("product_tags", idAndValue)

export const slimRegions = slimList("regions", (r) => ({
  id: r?.id ?? null,
  name: r?.name ?? null,
  currency_code: r?.currency_code ?? null,
  countries: (r?.countries ?? []).map((c: any) => c?.iso_2).filter(Boolean),
}))
