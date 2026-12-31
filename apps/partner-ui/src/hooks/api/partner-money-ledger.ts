import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"

/** READ ONLY: what JYT's books say about this partner. JYT alone writes either ledger. */

export type PartnerCredit = {
  id: string
  amount: number | string
  currency_code: string
  status: "Open" | "Applied" | "Cancelled"
  source_type?: string | null
  reason?: string | null
  created_at: string
}

export type PartnerCreditsResponse = {
  credits: PartnerCredit[]
  count: number
  open_total: number
  currency: string | null
}

export type PartnerFee = {
  id: string
  order_id: string
  order_total: number | string
  currency_code: string
  fee_basis: "percentage" | "flat"
  fee_rate: number
  fee_amount: number | string
  fee_type: "commission" | "retail_split"
  payment_gateway_bps?: number | null
  payment_gateway_amount?: number | string | null
  commission_bps?: number | null
  commission_amount?: number | string | null
  shipping_amount?: number | string | null
  shipping_currency_code?: string | null
  status: "accrued" | "invoiced" | "waived" | "reversed"
  accrued_at?: string | null
  created_at: string
}

export type PartnerFeesResponse = {
  fees: PartnerFee[]
  count: number
  offset: number
  limit: number
  summary: { by_currency: Record<string, { count: number; total_amount: number; net_amount: number }> }
}

export const usePartnerCredits = () =>
  useQuery({
    queryKey: ["partner-credits"],
    queryFn: () => sdk.client.fetch<PartnerCreditsResponse>("/partners/credits", { method: "GET" }),
  })

export const usePartnerFees = (partnerId: string | null | undefined, query: { limit: number; offset: number }) =>
  useQuery({
    queryKey: ["partner-fees", partnerId, query],
    enabled: !!partnerId,
    placeholderData: keepPreviousData,
    queryFn: () => sdk.client.fetch<PartnerFeesResponse>(`/partners/${partnerId}/fees`, { method: "GET", query }),
  })
