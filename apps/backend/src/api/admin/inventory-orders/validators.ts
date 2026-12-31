import { z } from "@medusajs/framework/zod";
// Query schema for listing inventory orders
import {
  INVENTORY_ORDER_STATUS,
  INVENTORY_ORDER_STATUS_INPUT,
  type InventoryOrderInputStatus,
} from "../../../modules/inventory_orders/constants";
import { PAYMENT_TERMS } from "../../../modules/inventory_orders/lib/payment-terms";

/** Mirrors the `inventory_shipment.status` enum (fullfilled_orders module). */
export const INVENTORY_SHIPMENT_STATUS_FILTER = [
  "booking_pending",
  "created",
  "pickup_scheduled",
  "picked_up",
  "in_transit",
  "out_for_delivery",
  "delivered",
  "rto",
  "cancelled",
] as const;

// Input schema for inventory order lines
export const inventoryOrderLineInputSchema = z.object({
  // #1662 — a line names EITHER an existing inventory item or, for a partner's
  // fabric/finished good whose variant core never gave an item, the variant
  // itself. Exactly one, enforced below: accepting both would leave two
  // sources for one fact and no rule for which wins.
  inventory_item_id: z.string().min(1).optional(),
  variant_id: z.string().min(1).optional(),
  // Allow decimal quantities >= 0 (0 allowed for empty seeded rows)
  quantity: z.number().nonnegative("Quantity must be zero or positive"),
  price: z.number().nonnegative("Price must be zero or positive"),
  // Per-unit extra charge on top of `price` (colour/dye job, finishing, …).
  extra_cost: z.number().nonnegative("Extra cost must be zero or positive").optional(),
  // Optional batch tag for the "keep batches as separate lines" quick-add mode.
  batch_number: z.number().int().positive().nullish(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).superRefine((val, ctx) => {
  if (!val.inventory_item_id && !val.variant_id) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["inventory_item_id"],
      message:
        "An order line needs either inventory_item_id or variant_id",
    });
  }
  if (val.inventory_item_id && val.variant_id) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["variant_id"],
      message:
        "Send inventory_item_id or variant_id, not both — variant_id is only for a variant that has no inventory item yet",
    });
  }
});

// Base ZodObject — kept separately so we can call .partial() on it for the
// update schema. Going through createInventoryOrdersSchema._def.schema breaks
// under Zod v4 (the internal _def shape changed; superRefine no longer exposes
// the inner schema at that path).
const inventoryOrdersBaseSchema = z.object({
  /**
   * Optional, because a SAMPLE order is created before anyone knows what is in
   * the box (#swatches). A non-sample order still requires at least one line —
   * enforced in the superRefine below, where `is_sample` is visible. Keeping
   * the rule there rather than here is what lets the two kinds differ.
   */
  order_lines: z.array(inventoryOrderLineInputSchema).optional().default([]),
  // Allow decimal order quantity (sum of line quantities)
  quantity: z.number().nonnegative("Order quantity must be zero or positive"),
  total_price: z.number().nonnegative("Total price must be zero or positive"),
  // Order-level tax entered at create time. Written as an order charge of type
  // "tax" (NOT folded into total_price) so the payable ceiling picks it up.
  tax_amount: z.number().nonnegative("Tax must be zero or positive").optional(),
  // #778 H9 — ISO currency code; defaults to inr at the DB layer when omitted.
  currency_code: z.string().min(3).max(3).optional(),
  // System-only statuses (e.g. "Partial") are intentionally excluded — see
  // INVENTORY_ORDER_STATUS_INPUT in the module constants (#778 H8).
  status: z.enum(
    INVENTORY_ORDER_STATUS_INPUT as [
      InventoryOrderInputStatus,
      ...InventoryOrderInputStatus[]
    ]
  ),
  expected_delivery_date: z.coerce.date(),
  order_date: z.coerce.date(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  shipping_address: z.record(z.string(), z.unknown()),
  stock_location_id: z.string(),
  from_stock_location_id: z.string().optional(),
  to_stock_location_id: z.string().optional(),
  is_sample: z.boolean().optional().default(false),
  /**
   * When the supplier is paid (#2315). Omitted on create → the DB default,
   * `on_receipt`. `advance` needs `advance_percent` (1–100).
   */
  payment_terms: z.enum(PAYMENT_TERMS).optional(),
  advance_percent: z.number().int().min(1).max(100).nullable().optional(),
});

/**
 * #2315 — an `advance` order must say how much. Without this, `advance` with no
 * percent would save and quietly allow nothing early — terms that read as
 * "paid in advance" and behave as "paid on receipt".
 */
const refinePaymentTerms = (
  data: { payment_terms?: string; advance_percent?: number | null },
  ctx: z.RefinementCtx
) => {
  if (data.payment_terms === "advance" && data.advance_percent == null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "advance_percent (1–100) is required when payment_terms is 'advance'",
      path: ["advance_percent"],
    })
  }
  if (data.payment_terms === "on_receipt" && data.advance_percent != null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "advance_percent must be omitted or null when payment_terms is 'on_receipt'",
      path: ["advance_percent"],
    })
  }
}

// Input schema for creating inventory orders
export const createInventoryOrdersSchema = inventoryOrdersBaseSchema.superRefine((data, ctx) => {
  refinePaymentTerms(data, ctx);

  // A samples/swatch order legitimately starts empty: the box has to arrive
  // before anyone can say what is in it, and the lines are filled in
  // afterwards. Every other order still needs something to order.
  if (!data.is_sample && (data.order_lines?.length ?? 0) === 0) {
    // `custom`, not `too_small`: the framework's error formatter regenerates
    // the message for a typed size issue ("Value for field 'order_lines' too
    // small…") and throws this wording away, which is the wording that says
    // WHY it was refused and what the exception is.
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "At least one order line is required (only a sample order may start with none)",
      path: ["order_lines"],
    });
  }

  if (!data.is_sample && data.quantity <= 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.too_small,
      minimum: 1,
      // Zod v4 renamed the legacy `type` field to `origin` for size-bound issues.
      origin: "number",
      inclusive: true,
      message: "Order quantity must be a positive number for non-sample orders",
      path: ["quantity"],
    });
  }

  // Require a to location via either stock_location_id or to_stock_location_id
  const toId = data.to_stock_location_id || data.stock_location_id
  if (!toId || toId.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "A 'to' stock location is required (use stock_location_id or to_stock_location_id)",
      path: ["to_stock_location_id"],
    })
  }

  // from and to must not be equal when both provided
  if (data.from_stock_location_id && toId && data.from_stock_location_id === toId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "from_stock_location_id cannot be the same as the 'to' stock location",
      path: ["from_stock_location_id"],
    })
  }
});

// Query schema for reading a single inventory order
export const ReadSingleInventoryOrderQuerySchema = z.object({
  fields: z.string().optional(),
})

// Input schema for updating inventory orders.
// `is_sample` carries `.optional().default(false)` on the base schema. A
// `.default()` survives `.partial()` in Zod v4, so an omitted `is_sample` on a
// partial update would silently inject `false` and flip a sample order to a
// non-sample one (the route spreads `...validatedBody` into the update input).
// Re-declare as plain optional (no default) so omission stays omitted.
export const updateInventoryOrdersSchema = inventoryOrdersBaseSchema
  .partial()
  .extend({
    is_sample: z.boolean().optional(),
    /**
     * #2289 S2 — required when `status` becomes "Delivered" on a non-sample
     * order: what was COUNTED per line. Only these quantities post stock.
     */
    received_lines: z
      .array(
        z.object({
          order_line_id: z.string().min(1),
          quantity: z.number().min(0),
        })
      )
      .optional(),
  })
  .superRefine(refinePaymentTerms);

// Type definitions for inventory orders
export type UpdateInventoryOrder = z.infer<typeof updateInventoryOrdersSchema>;
export type CreateInventoryOrder = z.infer<typeof createInventoryOrdersSchema>;

// Preprocessor that handles both a plain ISO date string and a
// filter-object with $gte / $lte keys (sent as bracket notation in URLs,
// e.g. order_date[$gte]=2026-03-01T00:00:00.000Z).
function preprocessDateFilter(val: unknown) {
  if (val === undefined || val === null || val === "") return undefined
  if (typeof val === "string") return new Date(val)
  if (typeof val === "object") {
    const obj = val as Record<string, unknown>
    const result: Record<string, Date> = {}
    if (obj.$gte) result.$gte = new Date(obj.$gte as string)
    if (obj.$lte) result.$lte = new Date(obj.$lte as string)
    if (obj.$gt)  result.$gt  = new Date(obj.$gt  as string)
    if (obj.$lt)  result.$lt  = new Date(obj.$lt  as string)
    return Object.keys(result).length > 0 ? result : undefined
  }
  return undefined
}

const dateFilterSchema = z.union([
  z.date(),
  z.object({
    $gte: z.date().optional(),
    $lte: z.date().optional(),
    $gt:  z.date().optional(),
    $lt:  z.date().optional(),
  }),
]).optional()

// Query schema for listing inventory orders
export const listInventoryOrdersQuerySchema = z.object({
  status: z.enum(INVENTORY_ORDER_STATUS).optional(),
  // Orders with at least one shipment in this state, e.g. `booking_pending`
  // (an India Post request waiting for staff to book it).
  shipment_status: z.enum(INVENTORY_SHIPMENT_STATUS_FILTER).optional(),
  q: z.string().optional(),
  // Allow decimal filter for quantity in queries as well
  quantity: z.preprocess(
    (val) => (val !== undefined && val !== null ? Number(val) : undefined),
    z.number().positive().optional()
  ),
  total_price: z.preprocess(
    (val) => (val !== undefined && val !== null ? Number(val) : undefined),
    z.number().nonnegative().optional()
  ),
  expected_delivery_date: z.preprocess(preprocessDateFilter, dateFilterSchema),
  order_date: z.preprocess(preprocessDateFilter, dateFilterSchema),
  offset: z.preprocess(
    (val) => (val !== undefined && val !== null ? Number(val) : undefined),
    z.number().int().min(0).default(0)
  ),
  limit: z.preprocess(
    (val) => (val !== undefined && val !== null ? Number(val) : undefined),
    z.number().int().min(1).max(100).default(20)
  ),
  order: z.string().optional(),
  // Add more fields as needed
});

// Type definition for listing inventory orders query
export type ListInventoryOrdersQuery = z.infer<typeof listInventoryOrdersQuerySchema>;

// Schema for updating order lines
export const updateOrderLineSchema = z
  .object({
    id: z.string().optional(), // Existing lines have IDs
    inventory_item_id: z.string().optional(),
    // #1662 — as on create: a NEW line may name an untracked variant instead.
    variant_id: z.string().optional(),
    quantity: z.number().optional(),
    price: z.number().optional(),
    // Per-unit extra charge on top of `price` (see inventoryOrderLineInputSchema).
    extra_cost: z.number().nonnegative().optional(),
    // Optional batch tag (see inventoryOrderLineInputSchema).
    batch_number: z.number().int().positive().nullish(),
    /**
     * A brand-new material named on the spot, for a samples/swatch order.
     *
     * A swatch is very often cloth we have never stocked, so there is no
     * inventory item OR variant to point at yet. Requiring one first would
     * mean leaving the open box to go create a catalogue entry, which is
     * exactly when details get lost. Sending `new_material` instead creates the
     * inventory item (and its raw-material record) as part of writing the line.
     */
    new_material: z
      .object({
        name: z.string().trim().min(1, "A new material needs a name"),
        color: z.string().trim().optional(),
        composition: z.string().trim().optional(),
        unit_of_measure: z.string().trim().optional(),
      })
      .optional(),
    // Explicit removal marker for an existing line: the update workflow
    // soft-deletes the line (by `id`) and dismisses its inventory-item link.
    // Without this key the middleware would strip it and a dropped line would
    // silently survive. A removal marker only needs `id` — the other fields
    // are ignored server-side (compensation reads the prior values).
    remove: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.remove) {
      if (!val.id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["id"],
          message: "A removal marker requires the existing line id",
        });
      }
      return; // removals skip the create/update field requirements
    }
    const hasItem = !!val.inventory_item_id && val.inventory_item_id.length > 0;
    const hasVariant = !!val.variant_id && val.variant_id.length > 0;
    const hasNewMaterial = !!val.new_material?.name;
    if (!hasItem && !hasVariant && !hasNewMaterial) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["inventory_item_id"],
        message:
          "An order line needs inventory_item_id, variant_id, or new_material (to create the item as the line is written)",
      });
    }
    // Naming a new material AND pointing at an existing one is ambiguous: it
    // would silently create a duplicate item beside the one you picked.
    if (hasNewMaterial && (hasItem || hasVariant)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["new_material"],
        message:
          "Send new_material only when the line has no inventory_item_id or variant_id — otherwise it would create a duplicate of the item you picked",
      });
    }
    if (hasItem && hasVariant) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["variant_id"],
        message:
          "Send inventory_item_id or variant_id, not both — variant_id is only for a variant that has no inventory item yet",
      });
    }
    /**
     * GREATER THAN ZERO, not "at least 1" — the same rule the partner schema
     * already carries (#2156), and for the same reason.
     *
     * The goods on these lines are cloth, yarn and trim, ordered in metres and
     * kilograms. `inventory_order_line.quantity` is a `model.float()` over a
     * Postgres `real`, and the CREATE path
     * (`inventoryOrderLineInputSchema`) has always accepted decimals. Only this
     * edit path floored them, so an order could be created holding 5.7 m and
     * then never corrected to 5.8 m: a supplier invoice measured in metres was
     * refused by our own validator, which blamed the number rather than the
     * rule. Neelkala invoice Neelkala/2026-27/007 is 14 lines and every one of them is a
     * decimal.
     *
     * 0 is still refused, deliberately: an emptied line is a REMOVAL, and
     * `remove: true` is how that is said. Accepting 0 would give one intent two
     * spellings, and only the removal path soft-deletes the line — the other
     * would leave a zero-quantity line on the order and in the payable
     * ceiling's arithmetic.
     */
    if (
      val.quantity == null ||
      !Number.isFinite(val.quantity) ||
      val.quantity <= 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["quantity"],
        message:
          "Quantity must be greater than 0 — to take a line off the order, mark it for removal instead",
      });
    }
    if (val.price == null || val.price < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["price"],
        message: "Price must be non-negative",
      });
    }
  });

export const updateInventoryOrderLinesSchema = z.object({
  data: z.object({
    quantity: z.number().optional(),
    total_price: z.number().optional(),
  }).optional(),
  order_lines: z.array(updateOrderLineSchema).min(1, "At least one order line is required"),
});

export type UpdateInventoryOrderLines = z.infer<typeof updateInventoryOrderLinesSchema>;

/**
 * An amount on an order that is not goods (#1737).
 *
 * ⚠️ `amount` is POSITIVE and the `type` carries the direction. A signed amount
 * would let one typo turn an obligation into a reduction with nothing in the
 * way — see `lib/order-charges.ts`.
 *
 * The `note` requirement for the lowering types is enforced in the route, not
 * here, so the message can name which type triggered it.
 */
export const createInventoryOrderChargeSchema = z.object({
  type: z.enum(["tax", "shipping", "discount", "adjustment"]),
  amount: z.number().positive("A charge amount must be positive — the type carries the direction"),
  note: z.string().min(1).optional(),
})

export type CreateInventoryOrderCharge = z.infer<
  typeof createInventoryOrderChargeSchema
>

/**
 * Correcting ONE charge (#2315): its amount and/or note. The type is fixed —
 * a tax turned into a discount is a different fact; remove it and add another.
 */
export const updateInventoryOrderChargeSchema = z
  .object({
    amount: z
      .number()
      .positive("A charge amount must be positive — the type carries the direction")
      .optional(),
    note: z.string().nullable().optional(),
  })
  .strict()
  .refine((d) => d.amount !== undefined || d.note !== undefined, {
    message: "Send an amount or a note to change",
  })

export type UpdateInventoryOrderCharge = z.infer<
  typeof updateInventoryOrderChargeSchema
>

/**
 * Rejecting a partner's proposed change (#1752) — the reason is optional (an
 * admin may refuse with no explanation), but when given it is shown to the partner.
 */
export const rejectInventoryOrderChangeSchema = z.object({
  reason: z.string().min(1).optional(),
})

export type RejectInventoryOrderChange = z.infer<
  typeof rejectInventoryOrderChangeSchema
>

/**
 * #2659 — an admin sorting the NEW items a partner proposed, one at a time,
 * before approving the change: rename/recolour one (`new_material`), or `drop`
 * it so approval never creates it. Exactly one of the two.
 */
export const reviseProposedNewLineSchema = z
  .object({
    drop: z.literal(true).optional(),
    new_material: z
      .object({
        name: z.string().trim().min(1).max(200).optional(),
        color: z.string().trim().max(100).optional(),
        composition: z.string().trim().max(200).optional(),
        unit_of_measure: z.string().trim().max(30).optional(),
      })
      .strict()
      .optional(),
    /**
     * Where the item lands on approval — a colour group (existing id, or a
     * new one by name) and/or a product variant. `null` clears it.
     */
    attach: z
      .object({
        raw_material_group_id: z.string().min(1).optional(),
        new_group_name: z.string().trim().min(1).max(200).optional(),
        variant_id: z.string().min(1).optional(),
        required_quantity: z.number().positive().optional(),
      })
      .strict()
      .refine((a) => !(a.raw_material_group_id && a.new_group_name), {
        message: "Pick an existing colour group OR name a new one, not both",
      })
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (v) => (v.drop ? v.new_material === undefined && v.attach === undefined : v.new_material !== undefined || v.attach !== undefined),
    { message: "Send drop: true alone, or new_material and/or attach" }
  )

export type ReviseProposedNewLine = z.infer<typeof reviseProposedNewLineSchema>

/**
 * Which partner an inventory order belongs to (#1737).
 *
 * ⚠️ Assignment only — `send-to-partner` is what COMMISSIONS work and tells the
 * partner. See the route for why a historical record needs a quiet writer.
 */
export const assignInventoryOrderPartnerSchema = z.object({
  partner_id: z.string().min(1),
})

export type AssignInventoryOrderPartner = z.infer<
  typeof assignInventoryOrderPartnerSchema
>
