import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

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

/**
 * GET /partners/me/instance/status, answered by JYT (so it works while the
 * server is down): is it answering, which version runs, does the shop use it,
 * and what is still needed to make on JYT from it. No address, no key.
 */
export type CheckState = "ready" | "needs_you" | "needs_jyt" | "not_checked"
export type ServerBuild = { commit: string; built_at: string | null }
export type ServerCheck = {
  key: string
  state: CheckState
  title: string
  detail: string
  at: string | null
  action: { label: string; to: string } | null
}
export type ServerStatus =
  | { plan: "shared"; server: null; checklist: [] }
  | {
      plan: "dedicated"
      server: {
        answering: boolean
        checked_at: string
        shop_on: "jyt" | "dedicated" | "both"
        version: ServerBuild | null
        latest: ServerBuild | null
        update: "up_to_date" | "update_available" | "not_known"
        last_update: { result: "updated" | "went_back" | "stopped" | "down" | "unclear"; at: string } | null
        last_heard_at: string | null
      }
      checklist: ServerCheck[]
    }

export const SERVER_STATUS_QUERY_KEY = ["partner-server-status"] as const

export const useServerStatus = () =>
  useQuery({
    queryKey: SERVER_STATUS_QUERY_KEY,
    queryFn: () => sdk.client.fetch<ServerStatus>("/partners/me/instance/status", { method: "GET" }),
    retry: false,
  })

/** Where makers send their pieces: kept on JYT, theirs to add and change. */
export type DeliveryAddressFields = {
  address_1: string
  address_2?: string | null
  city: string
  province: string
  postal_code: string
  phone: string
}
export type DeliveryAddress = {
  id: string
  name: string | null
  address: { [K in keyof DeliveryAddressFields]-?: string | null }
  complete: boolean
  locked: "pieces_on_the_way" | "job_with_maker" | "pieces_to_send" | null
}
type DeliveryAddresses = { delivery_addresses: DeliveryAddress[] }

const DELIVERY_ADDRESS_QUERY_KEY = ["partner-delivery-address"] as const

export const useDeliveryAddresses = () =>
  useQuery({
    queryKey: DELIVERY_ADDRESS_QUERY_KEY,
    queryFn: () => sdk.client.fetch<DeliveryAddresses>("/partners/me/delivery-address", { method: "GET" }),
    retry: false,
  })

/** Adds the first one without an id, else changes that one. */
export const useSaveDeliveryAddress = (id?: string) =>
  useMutation({
    mutationFn: (body: DeliveryAddressFields) =>
      sdk.client.fetch<DeliveryAddresses>(`/partners/me/delivery-address${id ? `/${id}` : ""}`, { method: "POST", body }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: DELIVERY_ADDRESS_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: SERVER_STATUS_QUERY_KEY })
    },
  })
