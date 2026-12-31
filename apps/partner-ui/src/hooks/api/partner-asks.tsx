import { FetchError } from "@medusajs/js-sdk"
import { QueryKey, UseQueryOptions, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * #3041 — GET /partners/asks: everything waiting on this partner, read live.
 * A row drops off once the partner acts, so the list needs no "mark done".
 */
export const partnerAsksQueryKeys = queryKeysFactory("partner-asks" as const)

export type PartnerAsk = {
  id: string
  kind:
    | "run_to_accept"
    | "run_to_count"
    | "estimate_request"
    | "quote_invite"
    | "material_to_confirm"
    | "delivery_to_count"
    | "bill_to_pay"
    | "sample_fault"
    | "task"
  title: string
  line: string | null
  priority: "high" | "normal"
  since: string | null
  due_at: string | null
  age_days: number | null
  resource_type: string
  resource_id: string
  related: Record<string, string>
  /** The portal page that opens straight onto the action. */
  web_path: string
  app: { screen: string; id: string | null }
}

export type PartnerAsksResponse = {
  asks: PartnerAsk[]
  count: number
  /** Kinds that could not be read this time: the list may be short. */
  partial: string[]
}

export const usePartnerAsks = (
  options?: Omit<
    UseQueryOptions<PartnerAsksResponse, FetchError, PartnerAsksResponse, QueryKey>,
    "queryFn" | "queryKey"
  >
) =>
  useQuery({
    queryKey: partnerAsksQueryKeys.list(),
    queryFn: () => sdk.client.fetch<PartnerAsksResponse>("/partners/asks", { method: "GET" }),
    // Asks change as the partner works elsewhere; keep the home honest.
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    ...options,
  })
