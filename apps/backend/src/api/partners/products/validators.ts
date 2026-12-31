import { z } from "@medusajs/framework/zod"

// Minimal validator to accept a product payload and target store
// We rely on createProductsWorkflow to validate deeper product structure
export const PartnerCreateProductReq = z
  .object({
    store_id: z.string().min(1, "store_id is required"),
    product: z.record(z.string(), z.any()),
  })
  .strict()

export type PartnerCreateProductReqType = z.infer<typeof PartnerCreateProductReq>

// GET /partners/products: the partner's whole catalogue (every store).
// Query strings arrive as text, hence the coercion.
export const PartnerListProductsParams = z.object({
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(20),
  offset: z.coerce.number().int().min(0).default(0),
})

export type PartnerListProductsParamsType = z.infer<typeof PartnerListProductsParams>

// #859 S3 (#862): the partner-editable "made-to-order & maker story" fields for
// an artisan product. All optional — a partner may set only a maker story, or
// only flip made-to-order, etc. `null` explicitly clears a field.
export const PartnerArtisanProductDetailReq = z
  .object({
    made_to_order: z.boolean().optional(),
    lead_time_days: z.number().int().min(0).max(3650).nullable().optional(),
    lead_time_label: z.string().trim().max(120).nullable().optional(),
    min_order_quantity: z.number().int().min(1).max(100000).nullable().optional(),
    maker_story: z.string().trim().max(5000).nullable().optional(),
    // #2732: process / workshop photos, uploaded first via /partners/uploads.
    production_photos: z.array(z.string().url().max(2000)).max(24).nullable().optional(),
  })
  .strict()

export type PartnerArtisanProductDetailReqType = z.infer<
  typeof PartnerArtisanProductDetailReq
>

/**
 * #1342: the partner-authored production spec for a product — the weave, its
 * measured parameters, the colour palette, and any spec the catalog doesn't
 * cover.
 *
 * Shape only. Whether a parameter is IN RANGE for the chosen technique is a
 * business rule and lives in `upsert-product-spec.ts`, which is the only layer
 * that knows the catalog.
 *
 * `colors` and `fields` REPLACE what is stored when present, so omitting a key
 * (leave alone) and sending `[]` (delete every entry) mean different things.
 */
const HEX = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/**
 * The columns a saved row comes back with. A form that loads the spec and
 * sends its rows back unchanged carries them too, and `.strict()` refused the
 * whole save over them: "Unrecognized fields: 'id, spec_id, created_at,
 * updated_at, deleted_at'" (Loomcraft Fabric Studio, 2026-12-07). Rows REPLACE
 * what is stored, so these say nothing the save needs. Dropped before the
 * strict check, which still catches a misspelled key.
 */
export const SPEC_ROW_SERVER_COLUMNS = [
  "id",
  "spec_id",
  "option_id",
  "created_at",
  "updated_at",
  "deleted_at",
] as const

const withoutServerColumns = (v: unknown) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return v
  const out: Record<string, unknown> = { ...(v as Record<string, unknown>) }
  for (const k of SPEC_ROW_SERVER_COLUMNS) delete out[k]
  return out
}

/** A spec row schema that ignores the stored columns of a row sent back. */
const specRow = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(withoutServerColumns, schema) as unknown as T

export const PartnerProductSpecColorReq = specRow(
  z
  .object({
    name: z.string().trim().min(1).max(120),
    hex_code: z
      .string()
      .trim()
      .regex(HEX, "Use a hex colour like #C9A227")
      .nullable()
      .optional(),
    usage_notes: z.string().trim().max(500).nullable().optional(),
    order: z.number().int().min(0).max(999).optional(),
    available: z.boolean().optional(),
  })
  .strict()
)

export const PartnerProductSpecFieldReq = specRow(
  z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().trim().max(120).nullable().optional(),
    value: z.string().trim().max(500).nullable().optional(),
    order: z.number().int().min(0).max(999).optional(),
  })
  .strict()
)

/**
 * A partner-defined selectable option group and its values.
 *
 * The partner names the axis, so this schema deliberately constrains nothing
 * about WHAT the choice is — "Embroidery", "Border", "Pallu finish" are all the
 * same shape. What it does constrain is size: an option group with 200 values
 * is not a choice, it is a search box, and a made-to-order page that renders
 * one has stopped being usable.
 */
export const PartnerProductSpecOptionValueReq = specRow(
  z
  .object({
    label: z.string().trim().min(1).max(160),
    note: z.string().trim().max(500).nullable().optional(),
    order: z.number().int().min(0).max(999).optional(),
    available: z.boolean().optional(),
    // #2456 — what choosing this value adds, GST-inclusive. Both null = free.
    price_per_piece: z.number().min(0).max(1_000_000).nullable().optional(),
    setup_fee: z.number().min(0).max(1_000_000).nullable().optional(),
    price_currency_code: z
      .string()
      .trim()
      .regex(/^[a-zA-Z]{3}$/, "Use a 3-letter currency code, e.g. inr.")
      .nullable()
      .optional(),
  })
  .strict()
  // A bare 500 is ₹500 on one storefront and €500 on another. Refused here
  // rather than guessed at the till.
  .refine(
    (v) =>
      !(Number(v.price_per_piece) > 0 || Number(v.setup_fee) > 0) ||
      !!v.price_currency_code,
    {
      message:
        "A priced choice needs price_currency_code (e.g. inr) — say which currency the surcharge is in.",
      path: ["price_currency_code"],
    }
  )
)

export const PartnerProductSpecOptionReq = specRow(
  z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().trim().max(120).nullable().optional(),
    help_text: z.string().trim().max(500).nullable().optional(),
    required: z.boolean().optional(),
    order: z.number().int().min(0).max(999).optional(),
    // Offered only on these variants of the product; omit or null for all.
    variant_ids: z.array(z.string().trim().min(1)).max(100).nullable().optional(),
    // A group with no values is not "no choice offered", it is a broken choice
    // the customer cannot satisfy — and if it is `required` too, the product
    // becomes unorderable. Rejected at the door rather than at add-to-cart.
    values: z.array(PartnerProductSpecOptionValueReq).min(1).max(40),
  })
  .strict()
)

export const PartnerProductSpecReq = z
  .object({
    weave_technique: z.string().trim().max(60).nullable().optional(),
    weave_label: z.string().trim().max(160).nullable().optional(),
    // Values are numbers per the catalog's param defs; ranges checked in the
    // workflow against the technique that was actually chosen.
    params: z.record(z.string(), z.number()).nullable().optional(),
    /**
     * The FINISHED piece, in centimetres — what a buyer means by "size".
     *
     * Bounded at 2000 cm to catch the typo (a 20-metre shawl), not to tell a
     * weaver what is possible; the same posture as the param ranges. Integers,
     * because the column is one and a half centimetre on a shawl is noise.
     */
    finished_length_cm: z.number().int().min(1).max(2000).nullable().optional(),
    finished_width_cm: z.number().int().min(1).max(2000).nullable().optional(),
    size_label: z.string().trim().max(80).nullable().optional(),
    finishes: z.array(z.string().trim().min(1).max(120)).max(20).nullable().optional(),
    notes: z.string().trim().max(5000).nullable().optional(),
    accepting_custom_orders: z.boolean().optional(),
    custom_order_lead_time_days: z
      .number()
      .int()
      .min(0)
      .max(3650)
      .nullable()
      .optional(),
    // 80: a natural-dye maker's swatch card runs ~70 numbered shades (Neelkala).
    colors: z.array(PartnerProductSpecColorReq).max(80).optional(),
    fields: z.array(PartnerProductSpecFieldReq).max(40).optional(),
    // Replaces wholesale when present, exactly like colors/fields.
    options: z.array(PartnerProductSpecOptionReq).max(12).optional(),
  })
  .strict()

export type PartnerProductSpecReqType = z.infer<typeof PartnerProductSpecReq>

/**
 * #1380 step 1 — body validation for the two partner create paths that had
 * NONE. Both passed `req.body as Record<string, any>` straight into
 * `createProductsWorkflow`, which is how the only Zod-guarded create path ended
 * up being the legacy route everyone assumed was the disposable one.
 *
 * Deliberately permissive about the product's interior: `createProductsWorkflow`
 * is still the authority on variant/option/price shape, and tightening that here
 * would reject payloads the partner UI sends today. What these add is the outer
 * guarantee — a title exists, and a typo'd top-level key is a 400 rather than a
 * silently ignored field.
 */
export const PartnerStoreCreateProductReq = z
  .object({
    title: z.string().trim().min(1, "title is required"),
  })
  .passthrough()

export type PartnerStoreCreateProductReqType = z.infer<
  typeof PartnerStoreCreateProductReq
>

/**
 * Quick-create takes a flat, closed payload — every field it understands is
 * listed here, so `.strict()` is safe and a misspelled `stock` or `qty` fails
 * loudly instead of silently creating a product with no stock.
 */
export const PartnerQuickCreateProductReq = z
  .object({
    title: z.string().trim().min(1, "title is required"),
    description: z.string().nullable().optional(),
    thumbnail: z.string().nullable().optional(),
    images: z.array(z.string()).optional(),
    price: z.number().min(0, "price must be a non-negative number"),
    stock_quantity: z
      .number()
      .min(0, "stock_quantity must be a non-negative number")
      .optional(),
    status: z.string().optional(),
  })
  .strict()

export type PartnerQuickCreateProductReqType = z.infer<
  typeof PartnerQuickCreateProductReq
>
