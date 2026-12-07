import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { PARTNER_PLAN_MODULE } from "../../../../../modules/partner-plan"
import PartnerPlanService from "../../../../../modules/partner-plan/service"
import { cancelPartnerSubscriptionWorkflow } from "../../../../../workflows/partner-subscription/cancel-subscription"
import { assignPartnerPlan } from "../../../../../lib/assign-partner-plan"

/**
 * GET /admin/partners/:id/subscription
 * List all subscriptions for a partner (with plan and payments).
 */
export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { id: partnerId } = req.params
  const service: PartnerPlanService = req.scope.resolve(PARTNER_PLAN_MODULE)

  const [subscriptions] = await service.listAndCountPartnerSubscriptions(
    { partner_id: partnerId },
    { take: 50, relations: ["plan", "payments"], order: { created_at: "DESC" } }
  )

  const [plans] = await service.listAndCountPartnerPlans(
    { is_active: true },
    { order: { sort_order: "ASC" }, take: 100 }
  )

  res.json({ subscriptions, plans })
}

/**
 * POST /admin/partners/:id/subscription
 * Admin: create/assign a subscription for a partner.
 * Body: { plan_id, payment_provider?, skip_payment? }
 */
export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { id: partnerId } = req.params
  const body = req.body as {
    plan_id: string
    payment_provider?: string
    skip_payment?: boolean
    notes?: string
  }

  const result = await assignPartnerPlan(req.scope, partnerId, body)

  res.status(201).json(result)
}

/**
 * DELETE /admin/partners/:id/subscription
 * Admin: cancel the partner's active subscription.
 */
export const DELETE = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const { id: partnerId } = req.params
  const service: PartnerPlanService = req.scope.resolve(PARTNER_PLAN_MODULE)

  const [subscriptions] = await service.listAndCountPartnerSubscriptions(
    { partner_id: partnerId, status: "active" },
    { take: 1 }
  )

  if (!subscriptions.length) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No active subscription")
  }

  const { result, errors } = await cancelPartnerSubscriptionWorkflow(req.scope).run({
    input: { subscription_id: subscriptions[0].id },
  })

  if (errors.length > 0) throw errors[0]
  res.json(result)
}
