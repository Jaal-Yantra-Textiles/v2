import { FetchError } from "@medusajs/js-sdk"
import { QueryKey, useMutation, useQuery, useQueryClient, UseQueryOptions } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { partnersQueryKeys as adminPartnersQueryKeys } from "./partners-admin"

/** #2732 — a partner's monthly bills and billing offers. */

export const PARTNER_BILLING_QUERY_KEY = "partner-billing" as const

export type PartnerBillLine = {
  type: "plan" | "fee" | "discount" | "shipping"
  label: string
  amount: number
}

export type PartnerBill = {
  id: string
  partner_id: string
  period_start: string
  period_end: string
  currency_code: string
  status: "open" | "paid" | "void"
  plan_amount: number
  fees_amount: number
  discount_amount: number
  deducted_amount: number
  amount_due: number
  lines: PartnerBillLine[] | null
  payment_url: string | null
  payment_reference: string | null
  sent_at: string | null
  paid_at: string | null
  metadata: Record<string, any> | null
}

export type PartnerBillingOffer = {
  id: string
  kind: "free_plan_months" | "fees_percent_off" | "fixed_off"
  value: number
  remaining: number | null
  status: "active" | "used" | "cancelled"
  reason: string
  source: string
  expires_at: string | null
  created_at: string
}

type PartnerBillingResponse = { bills: PartnerBill[]; offers: PartnerBillingOffer[] }

export const usePartnerBilling = (
  partnerId: string,
  options?: Omit<
    UseQueryOptions<PartnerBillingResponse, FetchError, PartnerBillingResponse, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: [PARTNER_BILLING_QUERY_KEY, partnerId],
    queryFn: async () =>
      sdk.client.fetch<PartnerBillingResponse>(`/admin/partners/${partnerId}/billing`, { method: "GET" }),
    ...options,
  })
  return { ...data, ...rest }
}

const useInvalidate = (partnerId: string) => {
  const queryClient = useQueryClient()
  return () => {
    queryClient.invalidateQueries({ queryKey: [PARTNER_BILLING_QUERY_KEY, partnerId] })
    queryClient.invalidateQueries({ queryKey: adminPartnersQueryKeys.details() })
  }
}

export type GrantOfferInput = {
  kind: PartnerBillingOffer["kind"]
  value: number
  reason: string
  bills?: number | null
  expires_at?: string | null
}

export const useGrantPartnerBillingOffer = (partnerId: string) => {
  const invalidate = useInvalidate(partnerId)
  return useMutation({
    mutationFn: async (body: GrantOfferInput) =>
      sdk.client.fetch<{ offer: PartnerBillingOffer; created: boolean }>(
        `/admin/partners/${partnerId}/billing-offers`,
        { method: "POST", body }
      ),
    onSuccess: invalidate,
  })
}

export const useCancelPartnerBillingOffer = (partnerId: string) => {
  const invalidate = useInvalidate(partnerId)
  return useMutation({
    mutationFn: async (offerId: string) =>
      sdk.client.fetch<{ offer: PartnerBillingOffer }>(
        `/admin/partners/${partnerId}/billing-offers/${offerId}/cancel`,
        { method: "POST" }
      ),
    onSuccess: invalidate,
  })
}

export const useSendPartnerBill = (partnerId: string) => {
  const invalidate = useInvalidate(partnerId)
  return useMutation({
    mutationFn: async ({ billId, preview }: { billId: string; preview?: boolean }) =>
      sdk.client.fetch<{ result: { sent: boolean; stage?: string; to?: string[]; subject?: string; reason?: string } }>(
        `/admin/partners/${partnerId}/billing/${billId}/send`,
        { method: "POST", body: { preview: !!preview } }
      ),
    onSuccess: invalidate,
  })
}

export const useMarkPartnerBillPaid = (partnerId: string) => {
  const invalidate = useInvalidate(partnerId)
  return useMutation({
    mutationFn: async ({ billId, reference }: { billId: string; reference: string }) =>
      sdk.client.fetch<{ bill: PartnerBill; claimed: boolean }>(
        `/admin/partners/${partnerId}/billing/${billId}/mark-paid`,
        { method: "POST", body: { reference } }
      ),
    onSuccess: invalidate,
  })
}
