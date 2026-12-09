import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_BILLING_MODULE } from "../../modules/partner_billing"

/**
 * Grant a partner a billing offer (#2732) — "2 months free at 10 production
 * runs", a goodwill % off fees, a one-off amount off. The next monthly bills
 * consume it (lib/partner-bill.ts).
 *
 * Runnable by name from a visual flow's "Trigger workflow" step
 * (`grant-partner-billing-offer`) and from POST /admin/partners/:id/billing-offers.
 *
 * `once_key` makes a flow safe to re-fire: a partner gets at most one offer
 * per key ("ten-runs-2-free"), whatever triggers it again.
 */
export type GrantPartnerBillingOfferInput = {
  partner_id: string
  kind: "free_plan_months" | "fees_percent_off" | "fixed_off"
  /** months for free_plan_months, percent for fees_percent_off, ₹ for fixed_off */
  value: number
  /** fees_percent_off: how many bills it lasts (omit = until expiry) */
  bills?: number | null
  reason: string
  source?: string
  expires_at?: string | null
  once_key?: string | null
}

export function validateOffer(input: GrantPartnerBillingOfferInput): void {
  const bad = (m: string) => {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, m)
  }
  if (!input.partner_id) bad("partner_id is required")
  if (!["free_plan_months", "fees_percent_off", "fixed_off"].includes(input.kind)) bad(`unknown offer kind ${input.kind}`)
  const v = Number(input.value)
  if (!Number.isFinite(v) || v <= 0) bad("value must be a positive number")
  if (input.kind === "free_plan_months" && (!Number.isInteger(v) || v > 24)) bad("free_plan_months is a whole number of months, at most 24")
  if (input.kind === "fees_percent_off" && v > 100) bad("fees_percent_off is at most 100")
  if (!String(input.reason || "").trim()) bad("reason is required: a discount with no stated origin cannot be audited")
}

export function remainingFor(input: GrantPartnerBillingOfferInput): number | null {
  if (input.kind === "free_plan_months") return Math.round(Number(input.value))
  if (input.kind === "fixed_off") return 1
  return input.bills != null ? Math.max(1, Math.round(Number(input.bills))) : null
}

const grantOfferStep = createStep(
  "grant-partner-billing-offer-step",
  async (input: GrantPartnerBillingOfferInput, { container }) => {
    validateOffer(input)
    const billing: any = container.resolve(PARTNER_BILLING_MODULE)

    if (input.once_key) {
      const prior: any[] = await billing.listPartnerBillingOffers({ partner_id: input.partner_id }, { take: null })
      const hit = prior.find((o) => (o.metadata as any)?.once_key === input.once_key)
      if (hit) return new StepResponse({ offer: hit, created: false }, null)
    }

    const offer = await billing.createPartnerBillingOffers({
      partner_id: input.partner_id,
      kind: input.kind,
      value: Math.round(Number(input.value)),
      remaining: remainingFor(input),
      status: "active",
      reason: String(input.reason).trim(),
      source: input.source || "admin",
      expires_at: input.expires_at ? new Date(input.expires_at) : null,
      metadata: input.once_key ? { once_key: input.once_key } : null,
    })
    return new StepResponse({ offer, created: true }, offer.id as string)
  },
  async (offerId, { container }) => {
    if (!offerId) return
    const billing: any = container.resolve(PARTNER_BILLING_MODULE)
    await billing.updatePartnerBillingOffers({ id: offerId, status: "cancelled" })
  }
)

export const grantPartnerBillingOfferWorkflow = createWorkflow(
  "grant-partner-billing-offer",
  (input: GrantPartnerBillingOfferInput) => {
    const result = grantOfferStep(input)
    return new WorkflowResponse(result)
  }
)
