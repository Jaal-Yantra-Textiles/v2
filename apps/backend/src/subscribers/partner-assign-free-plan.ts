import { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { PARTNER_PLAN_MODULE } from "../modules/partner-plan"
import PartnerPlanService from "../modules/partner-plan/service"
import { createPartnerSubscriptionWorkflow } from "../workflows/partner-subscription/create-subscription"
import { networkOnly } from "../lib/instance-profile"

async function partnerAssignFreePlanHandler({
  event: { data },
  container,
}: SubscriberArgs<{
  partner_id: string
  partner_admin_id: string
  email: string
  temp_password: string
}>) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service: PartnerPlanService = container.resolve(PARTNER_PLAN_MODULE)

  // The free plan: "JYT takes the payment" (slug `starter`, founder
  // 2026-12-08). `simple` is the legacy free plan, used only where starter
  // was never seeded.
  let [plans] = await service.listAndCountPartnerPlans(
    { slug: "starter", is_active: true },
    { take: 1 }
  )
  if (!plans.length) {
    ;[plans] = await service.listAndCountPartnerPlans({ slug: "simple" }, { take: 1 })
  }

  if (!plans.length) {
    // No free plan seeded yet, skip
    return
  }

  // Check if partner already has a subscription
  const [existing] = await service.listAndCountPartnerSubscriptions(
    { partner_id: data.partner_id, status: "active" },
    { take: 1 }
  )

  if (existing.length) {
    // Already has an active subscription
    return
  }

  // Assign the free plan
  try {
    await createPartnerSubscriptionWorkflow(container).run({
      input: {
        partner_id: data.partner_id,
        plan_id: plans[0].id,
      },
    })
  } catch (e) {
    // Don't block partner creation if subscription assignment fails
    logger.error("Failed to assign free plan to partner:", e as Error)
  }
}

export const config: SubscriberConfig = {
  event: "partner.created.fromAdmin",
}

// #343: JYT network work, off on a partner's store instance.
export default networkOnly(partnerAssignFreePlanHandler)
