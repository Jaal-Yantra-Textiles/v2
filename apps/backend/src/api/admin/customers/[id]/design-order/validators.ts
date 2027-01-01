import { z } from "zod"

import { DesignQuantitiesSchema } from "../../../../../lib/design-orders/line-quantity"

/**
 * #2645 — a deposit given AT creation, so the first PayU link and the first
 * email are for the deposit, not the total. Same rules as
 * `POST /admin/designs/orders/:lineItemId/deposit` (`decideDeposit`, which
 * re-checks everything against the real cart total); this only rejects what
 * can be rejected before a cart exists.
 */
const DepositFields = {
  deposit_pct: z.number().gt(0).lt(100).optional(),
  deposit_amount: z.number().gt(0).optional(),
  balance_trigger: z.enum(["manual", "dispatch"]).optional(),
}

/**
 * #2595 — a shop product (one variant) on the order, instead of a design
 * minted just to hold it. Always priced by hand (in `override_currency`, else
 * the cart's currency). `fulfil` says whether the piece comes off the shelf or
 * is made to order, and by whom.
 */
export const ProductLineSchema = z
  .object({
    variant_id: z.string().trim().min(1),
    price: z.number().gt(0),
    quantity: z.number().int().min(1).max(500).optional(),
    fulfil: z.enum(["stock", "make"]),
    partner_id: z.string().trim().min(1).nullish(),
    design_id: z.string().trim().min(1).nullish(),
  })
  .superRefine((v, ctx) => {
    if (v.fulfil === "stock" && v.partner_id) {
      ctx.addIssue({
        code: "custom",
        path: ["partner_id"],
        message: "A partner is for a made-to-order line; a from-stock line is not made.",
      })
    }
  })

const refineDeposit = (
  v: {
    deposit_pct?: number
    deposit_amount?: number
    balance_trigger?: string
    design_ids?: string[]
    product_lines?: unknown[]
    quantities?: Record<string, number>
  },
  ctx: z.RefinementCtx
) => {
  if (!(v.design_ids?.length ?? 0) && !(v.product_lines?.length ?? 0)) {
    ctx.addIssue({
      code: "custom",
      path: ["design_ids"],
      message: "Give at least one design (design_ids) or one shop product (product_lines).",
    })
  }
  // A quantity for a design that is not on the order is a typo, not a no-op.
  for (const designId of Object.keys(v.quantities ?? {})) {
    if (!(v.design_ids ?? []).includes(designId)) {
      ctx.addIssue({
        code: "custom",
        path: ["quantities", designId],
        message: "This design is not in design_ids, so it has no line to give a quantity to.",
      })
    }
  }
  if (v.deposit_pct !== undefined && v.deposit_amount !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["deposit_amount"],
      message: "Give deposit_pct OR deposit_amount, not both.",
    })
  }
  if (
    v.balance_trigger !== undefined &&
    v.deposit_pct === undefined &&
    v.deposit_amount === undefined
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["balance_trigger"],
      message: "balance_trigger needs a deposit_pct or deposit_amount.",
    })
  }
}

const CreateDesignOrderBase = z.object({
  design_ids: z.array(z.string()).default([]),
  product_lines: z.array(ProductLineSchema).max(50).optional(),
  currency_code: z.string().length(3).optional(),
  price_overrides: z.record(z.string(), z.number().min(0)).optional(),
  /**
   * Pieces per design, `{ design_id: n }`. The price (override or estimate)
   * stays PER PIECE. A design not named is one piece.
   */
  quantities: DesignQuantitiesSchema.optional(),
  override_currency: z.string().length(3).optional(),
  /**
   * 🔴 Where the buyer is buying FROM, as ISO-2. Optional, and the reason it
   * exists is that a cart without it is not merely incomplete — it is broken.
   *
   * An admin design order collects no address, so the cart named no country
   * and the checkout link could not be built. Writing one by hand does not
   * help: observed in prod on 2026-09-19, `/se/checkout/cart/<id>` AND
   * `/de/checkout/cart/<id>` both redirected to `/al/` — Albania — because the
   * storefront re-resolves the region and takes `countries[0]`.
   *
   * It also un-breaks shipping. `/store/shipping-options?cart_id=` cannot
   * geo-filter a cart with no country, so a Swedish buyer was offered Delhivery
   * and a Dharamshala pickup.
   *
   * Lower-cased here so "SE" and "se" cannot become two different carts.
   */
  country_code: z
    .string()
    .trim()
    .length(2)
    .transform((v) => v.toLowerCase())
    .optional(),
  ...DepositFields,
})

export const CreateDesignOrderSchema = CreateDesignOrderBase.superRefine(refineDeposit)

/**
 * The customer-less twin (#1817). Same body, plus an OPTIONAL customer —
 * `/admin/designs/draft-order` has no id in its path, so if a buyer is known
 * it travels in the body instead.
 */
export const CreateDesignDraftOrderSchema = CreateDesignOrderBase.extend({
  customer_id: z.string().min(1).nullish(),
}).superRefine(refineDeposit)
