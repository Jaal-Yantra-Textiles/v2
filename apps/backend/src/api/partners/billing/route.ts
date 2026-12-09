import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_BILLING_MODULE } from "../../../modules/partner_billing"
import { getPartnerFromAuthContext } from "../helpers"

/**
 * GET /partners/billing — the signed-in partner's monthly bills and billing
 * offers (#2732), for the plan page in the web portal and the apps.
 *
 * Shaped for the partner, not staff: no internal metadata, no void bills, and
 * a Pay link only on a bill that is still open.
 */
export function partnerBillView(b: any) {
  return {
    id: b.id,
    period_start: b.period_start,
    period_end: b.period_end,
    currency_code: b.currency_code,
    status: b.status,
    plan_amount: Number(b.plan_amount) || 0,
    fees_amount: Number(b.fees_amount) || 0,
    discount_amount: Number(b.discount_amount) || 0,
    deducted_amount: Number(b.deducted_amount) || 0,
    amount_due: Number(b.amount_due) || 0,
    lines: Array.isArray(b.lines)
      ? b.lines.map((l: any) => ({ type: l.type, label: l.label, amount: Number(l.amount) || 0 }))
      : [],
    pay_url: b.status === "open" ? b.payment_url ?? null : null,
    sent_at: b.sent_at ?? null,
    paid_at: b.paid_at ?? null,
  }
}

export function partnerOfferView(o: any) {
  return {
    id: o.id,
    kind: o.kind,
    value: Number(o.value) || 0,
    remaining: o.remaining == null ? null : Number(o.remaining),
    status: o.status,
    reason: o.reason,
    expires_at: o.expires_at ?? null,
  }
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const billing: any = req.scope.resolve(PARTNER_BILLING_MODULE)
  const [bills, offers] = await Promise.all([
    billing.listPartnerBills(
      { partner_id: partner.id, status: ["open", "paid"] },
      { take: 24, order: { period_start: "DESC" } }
    ),
    billing.listPartnerBillingOffers(
      { partner_id: partner.id, status: ["active", "used"] },
      { take: 50, order: { created_at: "DESC" } }
    ),
  ])
  res.json({ bills: bills.map(partnerBillView), offers: offers.map(partnerOfferView) })
}
