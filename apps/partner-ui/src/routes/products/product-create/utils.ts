import { HttpTypes } from "@medusajs/types"
import { castNumber } from "../../../lib/cast-number"
import {
  linkSharedOptions,
  type SharedOption,
} from "../../../lib/link-shared-options"
import { ProductCreateSchemaType } from "./types"

export const normalizeProductFormValues = (
  values: ProductCreateSchemaType & {
    status: HttpTypes.AdminProductStatus
    regionsCurrencyMap: Record<string, string>
    /** Shared options from `/partners/option-palettes`; matched ones are linked. */
    sharedOptions?: SharedOption[]
  }
): HttpTypes.AdminCreateProduct => {
  const linked = linkSharedOptions(
    values.options,
    values.variants.filter((variant) => variant.should_create),
    values.sharedOptions ?? []
  )
  const thumbnail = values.media?.find((media) => media.isThumbnail)?.url
  const images = values.media
    ?.filter((media) => !media.isThumbnail)
    .map((media) => ({ url: media.url }))

  const productTitle = values.title.trim()

  return {
    status: values.status,
    is_giftcard: false,
    tags: values?.tags?.length
      ? values.tags?.map((tag) => ({ id: tag }))
      : undefined,
    sales_channels: values?.sales_channels?.length
      ? values.sales_channels?.map((sc) => ({ id: sc.id }))
      : undefined,
    images,
    collection_id: values.collection_id || undefined,
    shipping_profile_id: values.shipping_profile_id || undefined,
    categories: values.categories.map((id) => ({ id })),
    type_id: values.type_id || undefined,
    handle: values.handle?.trim(),
    origin_country: values.origin_country || undefined,
    material: values.material || undefined,
    mid_code: values.mid_code || undefined,
    hs_code: values.hs_code || undefined,
    thumbnail,
    title: productTitle,
    subtitle: values.subtitle?.trim(),
    description: values.description?.trim(),
    discountable: values.discountable,
    width: values.width ? parseFloat(values.width) : undefined,
    length: values.length ? parseFloat(values.length) : undefined,
    height: values.height ? parseFloat(values.height) : undefined,
    weight: values.weight ? parseFloat(values.weight) : undefined,
    // Untitled rows dropped; shared options linked by id (see link-shared-options).
    options: linked.options as HttpTypes.AdminCreateProduct["options"],
    variants: normalizeVariants(
      linked.variants,
      values.regionsCurrencyMap,
      productTitle
    ),
  }
}

/** The stock to save for a variant: 0 unless counted, not a kit, and typed. */
export const initialStock = (variant: {
  manage_inventory?: boolean
  inventory_kit?: boolean
  stock_quantity?: string | number
}): number => {
  if (!variant.manage_inventory || variant.inventory_kit) {
    return 0
  }
  const raw = variant.stock_quantity
  if (raw === "" || raw === undefined || raw === null) {
    return 0
  }
  const n = castNumber(raw)
  return Number.isInteger(n) && n > 0 ? n : 0
}

export const normalizeVariants = (
  variants: ProductCreateSchemaType["variants"],
  regionsCurrencyMap: Record<string, string>,
  productTitle?: string
): HttpTypes.AdminCreateProductVariant[] => {
  return variants.map((variant) => {
    // Only a variant marked as a kit sends kit rows. Rows left behind after
    // the kit toggle (or managed inventory) is switched off must not ride along.
    const isKit = !!variant.manage_inventory && !!variant.inventory_kit
    const inventoryItems = (isKit ? variant.inventory || [] : [])
      .map((i) => {
        const quantity = i.required_quantity
          ? castNumber(i.required_quantity)
          : null

        if (!i.inventory_item_id || !quantity) {
          return false
        }

        return {
          ...i,
          required_quantity: quantity,
        }
      })
      .filter(
        (
          item
        ): item is { required_quantity: number; inventory_item_id: string } =>
          item !== false
      )

    return {
    title:
      variant.title ||
      productTitle ||
      Object.values(variant.options || {}).join(" / "),
    options: variant.options,
    sku: variant.sku || undefined,
    manage_inventory: !!variant.manage_inventory,
    allow_backorder: !!variant.allow_backorder,
    variant_rank: variant.variant_rank,
    // Only send inventory_items when the user explicitly configured kit items.
    // When empty, omit so Medusa auto-creates inventory items for managed variants.
    ...(inventoryItems.length > 0 ? { inventory_items: inventoryItems } : {}),
    // #2992 — stock typed at create; the server writes it at the partner's
    // own warehouse. Only a counted variant that is not a kit sends it.
    ...(initialStock(variant) > 0
      ? { stock_quantity: initialStock(variant) }
      : {}),
    prices: Object.entries(variant.prices || {})
      .map(([key, value]: any) => {
        if (value === "" || value === undefined) {
          return undefined
        }

        if (key.startsWith("reg_")) {
          return {
            currency_code: regionsCurrencyMap[key],
            amount: castNumber(value),
            rules: { region_id: key },
          }
        } else {
          return {
            currency_code: key,
            amount: castNumber(value),
          }
        }
      })
      .filter((v) => !!v),
  }})
}

export const decorateVariantsWithDefaultValues = (
  variants: ProductCreateSchemaType["variants"]
) => {
  return variants.map((variant) => ({
    ...variant,
    title: variant.title || "",
    sku: variant.sku || "",
    manage_inventory: variant.manage_inventory || false,
    allow_backorder: variant.allow_backorder || false,
    inventory_kit: variant.inventory_kit || false,
  }))
}
