import { FetchError } from "@medusajs/js-sdk"
import { UseMutationOptions, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import type { EstimateFacets, EstimatePrefill, InquiryVerdict } from "./partner-inquiries"

/**
 * #2753 S2c — a producer asks makers to price their design, and compares the
 * answers. Producer plan + design owner only (the backend decides).
 */
export const partnerEstimateRequestsQueryKeys = queryKeysFactory("partner-estimate-requests" as const)

export type EstimateState = "awaiting" | "declined" | "firm" | "expired"

export type MakerEstimate = {
  response_id: string
  maker: { id: string; name: string | null }
  state: EstimateState
  verdict: InquiryVerdict | null
  quantity: number | null
  unit: string | null
  unit_price: number | null
  setup_fee: number | null
  total: number | null
  currency_code: string
  lead_time_days: number | null
  notes: string | null
  firm_until: string | null
  submitted_at: string | null
  from_rate_card: EstimatePrefill | null
}

export type EstimateRequest = {
  id: string
  status: "open" | "closed"
  facets: EstimateFacets
  note: string | null
  reference_media_ids: string[]
  created_at: string
  estimates: MakerEstimate[]
}

export type CreateEstimateRequestPayload = {
  maker_ids: string[]
  facets: EstimateFacets
  note?: string | null
  reference_media_ids?: string[] | null
}

export const useDesignEstimateRequests = (designId: string, enabled = true) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerEstimateRequestsQueryKeys.list({ design_id: designId }),
    enabled: enabled && !!designId,
    queryFn: async () =>
      await sdk.client.fetch<{ estimate_requests: EstimateRequest[]; count: number }>(
        `/partners/designs/${designId}/estimate-requests`,
        { method: "GET" }
      ),
  })
  return { estimate_requests: data?.estimate_requests ?? [], ...rest }
}

export const useCreateEstimateRequest = (
  designId: string,
  options?: UseMutationOptions<{ estimate_request: EstimateRequest }, FetchError, CreateEstimateRequestPayload>
) =>
  useMutation({
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ estimate_request: EstimateRequest }>(
        `/partners/designs/${designId}/estimate-requests`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, context) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      options?.onSuccess?.(data, variables, context)
    },
    ...options,
  })
