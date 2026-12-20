import { FetchError } from "@medusajs/js-sdk"
import { QueryKey, UseQueryOptions, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import type { PartnerRoleSignals } from "../../lib/partner-role"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * #2942 — what this partner does (producer / maker / own store / drop-ship
 * maker), read by the server from its records. Every contextual screen
 * decides from this through `lib/partner-role.ts`.
 */
export const partnerRoleQueryKeys = queryKeysFactory("partner-role-signals" as const)

type PartnerRoleSignalsResponse = { signals: PartnerRoleSignals }

export const usePartnerRoleSignals = (
  options?: Omit<
    UseQueryOptions<PartnerRoleSignalsResponse, FetchError, PartnerRoleSignalsResponse, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerRoleQueryKeys.all,
    queryFn: async () =>
      await sdk.client.fetch<PartnerRoleSignalsResponse>("/partners/role-signals", {
        method: "GET",
      }),
    // Changes only when the partner starts doing something new.
    staleTime: 5 * 60 * 1000,
    ...options,
  })

  return { ...rest, signals: data?.signals ?? null }
}
