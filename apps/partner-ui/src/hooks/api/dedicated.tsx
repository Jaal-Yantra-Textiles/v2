import { useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"

/**
 * #343 — GET /partners/dedicated/status, answered by the partner's own
 * instance (instance-routes.ts sends `dedicated` there). Booleans and labels
 * only: the instance never sends a key, salt or token back.
 */
export type ProviderMode = "own" | "default" | "not_set"

export type DedicatedStatus =
  | { dedicated: false }
  | {
      dedicated: true
      plan: "dedicated"
      partner_id: string
      providers: {
        email: { mode: ProviderMode; label: string | null }
        payments: {
          provider: "payu"
          mode: ProviderMode
          registered: boolean
          can_store_secrets: boolean
          payu_mode: "test" | "live" | null
        }
        files: { mode: ProviderMode; folder: string | null }
        couriers: {
          /** own: the partner's own Delhivery account (#343). */
          mode: ProviderMode
          linked: boolean
          provider_id: string | null
          /** "Your own Delhivery" | "Via JYT" | "Not set" (older servers omit it). */
          label?: string
        }
      }
    }

export const DEDICATED_STATUS_QUERY_KEY = ["partner-dedicated-status"] as const

/** Only asked while the portal is signed into the instance. */
export const useDedicatedStatus = (options: { enabled: boolean }) =>
  useQuery({
    queryKey: DEDICATED_STATUS_QUERY_KEY,
    queryFn: () =>
      sdk.client.fetch<DedicatedStatus>("/partners/dedicated/status", { method: "GET" }),
    enabled: options.enabled,
    retry: false,
  })
