import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_PLAN_MODULE } from "../modules/partner-plan"
import type PartnerPlanService from "../modules/partner-plan/service"
import { PaymentProvider, SubscriptionPaymentStatus } from "../modules/partner-plan/types"
import { createPartnerSubscriptionWorkflow } from "../workflows/partner-subscription/create-subscription"

export type AssignPartnerPlanInput = {
  plan_id: string
  payment_provider?: string
  /** Admin comps the first month: records a manual, completed payment. */
  skip_payment?: boolean
  notes?: string
}

/** The plan, or a 404 when it does not exist or is switched off. */
export async function assertPlanAssignable(container: any, planId: string): Promise<any> {
  const service: PartnerPlanService = container.resolve(PARTNER_PLAN_MODULE)
  const plan = await service.retrievePartnerPlan(planId).catch(() => null)
  if (!plan || !plan.is_active) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Plan not found or inactive")
  }
  return plan
}

/**
 * Put a partner on a plan (admin). Shared by POST /admin/partners/:id/subscription
 * and partner creation, where choosing "Producer" means choosing a plan whose
 * features carry `producer: true` (#2732): the producer tools are gated by the
 * plan, not by a flag on the partner.
 */
export async function assignPartnerPlan(
  container: any,
  partnerId: string,
  input: AssignPartnerPlanInput
): Promise<any> {
  if (!input?.plan_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "plan_id is required")
  }

  const service: PartnerPlanService = container.resolve(PARTNER_PLAN_MODULE)
  const plan = await assertPlanAssignable(container, input.plan_id)

  const { result, errors } = await createPartnerSubscriptionWorkflow(container).run({
    input: {
      partner_id: partnerId,
      plan_id: input.plan_id,
      payment_provider: input.payment_provider || "manual",
      metadata: input.notes ? { admin_notes: input.notes } : undefined,
    },
  })
  if (errors.length > 0) throw errors[0]

  if (plan.price > 0 && input.skip_payment) {
    const now = new Date()
    const periodEnd = new Date(now)
    periodEnd.setMonth(periodEnd.getMonth() + 1)
    await service.createSubscriptionPayments({
      amount: plan.price,
      currency_code: plan.currency_code || "inr",
      status: SubscriptionPaymentStatus.COMPLETED,
      provider: PaymentProvider.MANUAL,
      provider_reference_id: `admin_comp_${Date.now()}`,
      provider_data: { admin_assigned: true, notes: input.notes },
      period_start: now,
      period_end: periodEnd,
      paid_at: now,
      subscription_id: (result as any).subscription?.id,
    })
  }

  return result
}
