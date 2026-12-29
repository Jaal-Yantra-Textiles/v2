import { z } from "@medusajs/framework/zod"

/**
 * Validators for the onboarding profile (issue #648, slice 1).
 *
 * Two callers, one set of answers: the partner's own PUT, and the staff PUT on
 * /admin/partners/:id/onboarding-profile. They differ in one field — the agreed
 * commission (`commission_bps`) is set by staff; the partner reads it.
 *
 * Every field is optional so the wizard can save partial progress per step.
 * Enums are pinned to the model's allowed values — garbage is rejected.
 */
const onboardingAnswersSchema = z
  .object({
    what_they_sell: z
      .enum(["apparel", "home_textiles", "fabric", "yarn", "accessories", "other"])
      .nullable()
      .optional(),
    price_range: z
      .enum(["economy", "mid", "premium", "luxury"])
      .nullable()
      .optional(),
    has_inventory_info: z.boolean().nullable().optional(),
    does_stock: z.boolean().nullable().optional(),
    does_weaving: z.boolean().nullable().optional(),
    person_type: z
      .enum([
        "individual",
        "business",
        "manufacturer",
        "wholesaler",
        "retailer",
        "artisan",
        "other",
      ])
      .nullable()
      .optional(),
    team_size: z.number().int().min(0).max(100000).nullable().optional(),
    payment_collection: z
      .enum(["through_us", "themselves"])
      .nullable()
      .optional(),
    // #859 S1 / #860 — how the partner wants to sell.
    selling_mode: z
      .enum(["dedicated_storefront", "core_channel_listing"])
      .nullable()
      .optional(),
    // #859 / #861 — supplier capability (we place orders WITH this partner).
    // Orthogonal to selling_mode; a partner can be both.
    supplies_to_platform: z.boolean().nullable().optional(),
    completed: z.boolean().optional(),
  })
  .strict()

/** Staff: every answer, plus the agreed commission. */
export const adminOnboardingProfileUpdateSchema = onboardingAnswersSchema.extend({
  // Agreed commission in basis points (1000 = 10.00%). Capped at 100%.
  commission_bps: z.number().int().min(0).max(10000).nullable().optional(),
})

/**
 * Partner: the answers only. A portal page loaded before this change still
 * sends `commission_bps`, so the key is accepted, whatever its value, and
 * dropped here — the rest is saved and the stored rate is left as it is.
 */
export const onboardingProfileUpdateSchema = onboardingAnswersSchema
  .extend({ commission_bps: z.unknown().optional() })
  .transform(({ commission_bps: _setByStaff, ...answers }) => answers)

export type OnboardingProfileUpdateInput = z.infer<
  typeof onboardingProfileUpdateSchema
>

export type AdminOnboardingProfileUpdateInput = z.infer<
  typeof adminOnboardingProfileUpdateSchema
>
