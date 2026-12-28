import { FetchError } from "@medusajs/js-sdk"
import { UseMutationOptions, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { partnerProductionRunsQueryKeys } from "./partner-production-runs"

/** Founder 2026-12-28 — pieces of the producer's job lost in transit (GET /partners/transit-losses). */
export type PartnerTransitLoss = {
  id: string
  production_run_id: string
  pieces_lost: number
  unit_value: number
  amount: number
  currency_code: string | null
  carrier: string | null
  awb: string | null
  producer_choice: "credit" | "replacement" | null
  choices: Array<"credit" | "replacement">
  credit_amount: number | null
  credit_used: number | null
  credit_remaining: number | null
  replacement_job_id: string | null
  created_at: string
}

export const partnerTransitLossesQueryKeys = queryKeysFactory("partner-transit-losses" as const)

export const usePartnerTransitLosses = (productionRunId: string | undefined) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerTransitLossesQueryKeys.list({ production_run_id: productionRunId }),
    queryFn: async () =>
      await sdk.client.fetch<{ transit_losses: PartnerTransitLoss[]; count: number }>(
        `/partners/transit-losses?production_run_id=${encodeURIComponent(productionRunId!)}`,
        { method: "GET" }
      ),
    enabled: !!productionRunId,
  })
  return { ...rest, transitLosses: data?.transit_losses ?? [] }
}

export const useChooseTransitLoss = (
  producerRunId: string,
  options?: UseMutationOptions<
    { transit_loss: PartnerTransitLoss },
    FetchError,
    { id: string; choice: "credit" | "replacement"; maker_partner_id?: string }
  >
) => {
  const { onSuccess, ...restOptions } = options || {}
  return useMutation({
    mutationFn: async ({ id, ...body }) =>
      await sdk.client.fetch<{ transit_loss: PartnerTransitLoss }>(`/partners/transit-losses/${id}/choose`, {
        method: "POST",
        body,
      }),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerTransitLossesQueryKeys.all })
      queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.detail(producerRunId) })
      onSuccess?.(data, variables, onMutateResult, context)
    },
    ...restOptions,
  })
}
