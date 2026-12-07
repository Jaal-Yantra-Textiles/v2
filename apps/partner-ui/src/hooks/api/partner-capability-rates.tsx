import { FetchError } from "@medusajs/js-sdk"
import { useMutation, UseMutationOptions, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { partnerCapabilitiesQueryKeys } from "./partner-inquiries"

/**
 * #2753 S2a — the maker's own rate card, sample edits and the
 * "Take work from other partners" switch.
 */

export const partnerCapabilityRatesQueryKeys = queryKeysFactory("partner-capability-rates" as const)
export const partnerWorkSettingsQueryKeys = queryKeysFactory("partner-work-settings" as const)

export type CapabilityRate = {
  id: string
  technique: string
  sample_id: string | null
  unit: string
  min_qty: number | null
  max_qty: number | null
  currency_code: string
  price_low: number | string
  price_high: number | string | null
  setup_fee: number | string | null
  lead_days: number | null
  tax_basis: "gst_exclusive" | "gst_inclusive" | "unknown"
  source: "partner_quoted" | "admin_estimate" | "from_past_runs"
  status: "proposed" | "confirmed"
  observed_at: string
  notes: string | null
}

export type RateInput = {
  technique: string
  unit?: string
  min_qty?: number | null
  max_qty?: number | null
  currency_code?: string
  price_low: number
  price_high?: number | null
  setup_fee?: number | null
  lead_days?: number | null
  tax_basis?: "gst_exclusive" | "gst_inclusive" | "unknown"
  notes?: string | null
}

type RatesResponse = {
  rates: CapabilityRate[]
  count: number
  techniques: { slug: string; label: string }[]
  units: string[]
}

export const usePartnerCapabilityRates = () => {
  const { data, ...rest } = useQuery({
    queryKey: partnerCapabilityRatesQueryKeys.lists(),
    queryFn: async () =>
      await sdk.client.fetch<RatesResponse>("/partners/capabilities/rates", { method: "GET" }),
  })
  return {
    rates: data?.rates ?? [],
    techniques: data?.techniques ?? [],
    units: data?.units ?? [],
    ...rest,
  }
}

const invalidateRates = async () => {
  await queryClient.invalidateQueries({ queryKey: partnerCapabilityRatesQueryKeys.all })
  // The opt-in's effective value depends on whether any rate exists.
  await queryClient.invalidateQueries({ queryKey: partnerWorkSettingsQueryKeys.all })
}

export const useCreateCapabilityRate = (
  options?: UseMutationOptions<{ rate: CapabilityRate }, FetchError, RateInput>
) =>
  useMutation({
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ rate: CapabilityRate }>("/partners/capabilities/rates", {
        method: "POST",
        body: payload,
      }),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await invalidateRates()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })

export const useUpdateCapabilityRate = (
  options?: UseMutationOptions<{ rate: CapabilityRate }, FetchError, { id: string } & Partial<RateInput>>
) =>
  useMutation({
    mutationFn: async ({ id, ...payload }) =>
      await sdk.client.fetch<{ rate: CapabilityRate }>(`/partners/capabilities/rates/${id}`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await invalidateRates()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })

export const useDeleteCapabilityRate = (
  options?: UseMutationOptions<unknown, FetchError, string>
) =>
  useMutation({
    mutationFn: async (id) =>
      await sdk.client.fetch(`/partners/capabilities/rates/${id}`, { method: "DELETE" }),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await invalidateRates()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })

export type SampleUpdate = {
  id: string
  title?: string
  technique?: string | null
  material?: string | null
  product_type?: string | null
  notes?: string | null
}

export const useUpdateCapabilitySample = (
  options?: UseMutationOptions<unknown, FetchError, SampleUpdate>
) =>
  useMutation({
    mutationFn: async ({ id, ...payload }) =>
      await sdk.client.fetch(`/partners/capabilities/samples/${id}`, { method: "POST", body: payload }),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({ queryKey: partnerCapabilitiesQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })

export const useDeleteCapabilitySample = (
  options?: UseMutationOptions<unknown, FetchError, string>
) =>
  useMutation({
    mutationFn: async (id) =>
      await sdk.client.fetch(`/partners/capabilities/samples/${id}`, { method: "DELETE" }),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({ queryKey: partnerCapabilitiesQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })

export type PartnerWorkSettings = {
  accepts_partner_work: boolean | null
  effective: boolean
  rate_count: number
  /** Shown to sellers looking for a maker to drop-ship (listed by default). */
  dropship_listed: boolean
}

export const usePartnerWorkSettings = () => {
  const { data, ...rest } = useQuery({
    queryKey: partnerWorkSettingsQueryKeys.details(),
    queryFn: async () =>
      await sdk.client.fetch<{ settings: PartnerWorkSettings }>("/partners/capabilities/settings", {
        method: "GET",
      }),
  })
  return { settings: data?.settings ?? null, ...rest }
}

export const useUpdatePartnerWorkSettings = (
  options?: UseMutationOptions<{ settings: PartnerWorkSettings }, FetchError, { accepts_partner_work?: boolean | null; dropship_listed?: boolean }>
) =>
  useMutation({
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ settings: PartnerWorkSettings }>("/partners/capabilities/settings", {
        method: "POST",
        body: payload,
      }),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({ queryKey: partnerWorkSettingsQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
