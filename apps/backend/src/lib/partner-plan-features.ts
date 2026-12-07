import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * #2732 — plan features decide what a partner may do.
 *
 * A partner's plan is the plan on their ACTIVE subscription. `features` is a
 * free json blob on `partner_plan`; the keys read through here are the ones
 * that gate behaviour, so they are named once below.
 */
export const PLAN_FEATURE_PRODUCER = "producer"

/**
 * The features of the partner's active plan, or `{}` when they have no active
 * subscription. Two active subscriptions is a data error; we do not pick one
 * by row order — any of them granting a feature does not count, only a single
 * unambiguous plan does.
 */
export async function getPartnerPlanFeatures(
  container: any,
  partnerId: string
): Promise<Record<string, unknown>> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partner_subscription",
    filters: { partner_id: partnerId, status: "active" },
    fields: ["id", "plan.id", "plan.features"],
  })
  const plans = new Set((data ?? []).map((s: any) => s?.plan?.id).filter(Boolean))
  if (plans.size !== 1) return {}
  return ((data[0]?.plan?.features ?? {}) as Record<string, unknown>) || {}
}

/** PURE: a feature is on only when it is literally `true`. */
export function isPlanFeatureOn(features: Record<string, unknown> | null | undefined, key: string): boolean {
  return features?.[key] === true
}

export async function partnerHasPlanFeature(
  container: any,
  partnerId: string,
  key: string
): Promise<boolean> {
  return isPlanFeatureOn(await getPartnerPlanFeatures(container, partnerId), key)
}
