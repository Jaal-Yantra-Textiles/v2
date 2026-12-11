import { useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/** #2732 — the signed-in partner's monthly bills and billing offers. */

export type PartnerBillLine = { type: "plan" | "fee" | "discount" | "shipping"; label: string; amount: number }

export type PartnerBill = {
  id: string
  period_start: string
  period_end: string
  currency_code: string
  status: "open" | "paid"
  plan_amount: number
  fees_amount: number
  discount_amount: number
  deducted_amount: number
  amount_due: number
  lines: PartnerBillLine[]
  /** Set only while the bill is open. */
  pay_url: string | null
  sent_at: string | null
  paid_at: string | null
}

export type PartnerBillingOffer = {
  id: string
  kind: "free_plan_months" | "fees_percent_off" | "fixed_off"
  value: number
  remaining: number | null
  status: "active" | "used"
  reason: string
  expires_at: string | null
}

type Response = { bills: PartnerBill[]; offers: PartnerBillingOffer[] }

export const partnerBillingQueryKeys = queryKeysFactory("partner_billing" as const)

export const usePartnerBilling = () => {
  const { data, ...rest } = useQuery({
    queryKey: partnerBillingQueryKeys.detail("current"),
    queryFn: () => sdk.client.fetch<Response>("/partners/billing", { method: "GET" }),
  })
  return { bills: data?.bills ?? [], offers: data?.offers ?? [], ...rest }
}
