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

export type EstimateState = "awaiting" | "declined" | "firm" | "expired" | "accepted" | "turned_down"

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
  /** S2d — set when the producer took this estimate. */
  accepted_at: string | null
  /** The maker's run this estimate became. */
  production_run_id: string | null
  /** S2d — the job: the maker's run status, and the producer's own run to open. */
  job: { maker_run_id: string; maker_run_status: string; producer_run_id: string | null } | null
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
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
    ...options,
  })

export type AcceptEstimateResult = {
  production_run: { id: string; status: string }
  maker_run: { id: string; status: string }
  accepted: { maker_id: string; total: number; currency_code: string; quantity: number }
}

/**
 * #2753 S2d — take one maker's firm estimate. Creates the producer's run and
 * the maker's run under it, waiting for the maker to accept.
 */
export const useAcceptEstimate = (
  designId: string,
  options?: UseMutationOptions<AcceptEstimateResult, FetchError, { request_id: string; response_id: string }>
) =>
  useMutation({
    ...options,
    mutationFn: async ({ request_id, response_id }) =>
      await sdk.client.fetch<AcceptEstimateResult>(
        `/partners/designs/${designId}/estimate-requests/${request_id}/accept`,
        { method: "POST", body: { response_id } }
      ),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      await queryClient.invalidateQueries({ queryKey: ["partner-production-runs"] })
      await queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
      options?.onSuccess?.(...args)
    },
  })
