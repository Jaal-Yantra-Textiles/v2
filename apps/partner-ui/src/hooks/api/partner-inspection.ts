import { FetchError } from "@medusajs/js-sdk"
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client/client"
import type { DraftInspectionQuestion, InspectionRule } from "../../lib/inspection"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { partnerEstimateRequestsQueryKeys } from "./partner-estimate-requests"
import { finishedPriceQueryKeys } from "./partner-purchases"

/** JYT's paid inspection of a maker's pieces: the producer's choice, off unless they switch it on. */
const inspectionQueryKeys = queryKeysFactory("partner-inspection" as const)

export type InspectionPrice = { fee: number; gst: number; rounding: number; amount: number }
/** `why`: the reason there is no amount yet, in words. */
export type InspectionQuote = { price: InspectionPrice; why: null } | { price: null; why: string }

export type RequestInspection = {
  wanted: boolean
  can_change: boolean
  blocked: string | null
  /** Where the maker sends the pieces. */
  sent_to: { name: string; city: string | null } | null
  /** `own_fabric`: the same with the maker's own fabric, when they offer one. */
  quotes: Array<InspectionQuote & { response_id: string; own_fabric?: InspectionQuote | null }>
}

export const useRequestInspection = (designId: string, requestId: string, enabled = true) => {
  const { data, ...rest } = useQuery({
    queryKey: inspectionQueryKeys.detail(requestId),
    enabled: enabled && !!designId && !!requestId,
    // The fabric behind the amount can change between two looks.
    staleTime: 0,
    queryFn: () =>
      sdk.client.fetch<{ inspection: RequestInspection }>(`/partners/designs/${designId}/estimate-requests/${requestId}/inspection`, {
        method: "GET",
      }),
  })
  return { inspection: data?.inspection, ...rest }
}

export const useSetInspection = (designId: string, requestId: string) =>
  useMutation<{ inspection: RequestInspection }, FetchError, boolean>({
    mutationFn: (wanted) =>
      sdk.client.fetch(`/partners/designs/${designId}/estimate-requests/${requestId}/inspection`, { method: "POST", body: { wanted } }),
    onSuccess: (data) => queryClient.setQueryData(inspectionQueryKeys.detail(requestId), data),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: inspectionQueryKeys.detail(requestId) })
      void queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      // The courier goes by way of JYT, or no longer.
      void queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.detail(requestId) })
      void queryClient.invalidateQueries({ queryKey: finishedPriceQueryKeys.detail(designId) })
    },
  })

export type DraftInspection = {
  available: boolean
  blocked: string | null
  sent_to: { name: string; city: string | null } | null
  rule: InspectionRule
  quotes: Array<InspectionQuote & { maker_id: string }>
}

/** What it would cost on a request that is not sent yet. */
export const useDraftInspection = (designId: string, question: DraftInspectionQuestion | null) => {
  const { data, ...rest } = useQuery({
    queryKey: inspectionQueryKeys.list({ design_id: designId, question }),
    enabled: !!designId && !!question,
    placeholderData: keepPreviousData,
    queryFn: () =>
      sdk.client.fetch<{ inspection: DraftInspection }>(`/partners/designs/${designId}/inspection-price`, { method: "POST", body: question! }),
  })
  return { inspection: data?.inspection, ...rest }
}
