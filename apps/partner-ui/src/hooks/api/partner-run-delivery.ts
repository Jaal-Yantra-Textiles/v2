import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * How a maker's finished pieces reach the producer who hired them: where they
 * go, and whether they are insured on the way. `runId` is the MAKER's run;
 * only its producer may read or change these (404 for anyone else).
 */
export type RunSendTo = {
  production_run_id: string
  send_to_kind: "location" | "customer" | null
  send_to_location_id: string | null
  /** "jyt": only JYT can change it. */
  set_by?: "jyt" | "producer" | null
  your_location_ids: string[]
  your_locations?: Array<{ id: string; name: string | null; city: string | null }>
}

export type RunTransitInsurance = {
  production_run_id: string
  insure_in_transit: boolean
  /** Couriers that can insure; any other is refused while insurance is on. */
  insurable_carriers: string[]
}

export type RunDeliveryChange = { location_id?: string | null; insure_in_transit?: boolean }

export const runDeliveryQueryKeys = queryKeysFactory("partner-run-delivery" as const)

export const useRunDelivery = (runId: string) =>
  useQuery({
    queryKey: runDeliveryQueryKeys.detail(runId),
    enabled: !!runId,
    queryFn: async () => {
      const [sendTo, insurance] = await Promise.all([
        sdk.client.fetch<RunSendTo>(`/partners/production-runs/${runId}/send-to`, { method: "GET" }),
        sdk.client.fetch<RunTransitInsurance>(`/partners/production-runs/${runId}/transit-insurance`, {
          method: "GET",
        }),
      ])
      return { sendTo, insurance }
    },
  })

/** Saves only what changed. Two separate settings, so a refusal of one leaves the other as saved. */
export const useUpdateRunDelivery = (runId: string) =>
  useMutation<void, FetchError, RunDeliveryChange>({
    mutationFn: async ({ location_id, insure_in_transit }) => {
      if (location_id !== undefined) {
        await sdk.client.fetch(`/partners/production-runs/${runId}/send-to`, {
          method: "POST",
          body: { location_id },
        })
      }
      if (insure_in_transit !== undefined) {
        await sdk.client.fetch(`/partners/production-runs/${runId}/transit-insurance`, {
          method: "POST",
          body: { insure_in_transit },
        })
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: runDeliveryQueryKeys.detail(runId) }),
  })
