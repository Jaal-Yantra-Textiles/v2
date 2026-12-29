import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/**
 * #343 — the partner's own provider accounts (GET /partners/providers).
 * Each category runs on JYT's default unless the partner added their own.
 * No secret is ever sent back: only a masked hint of the key.
 */
export type PartnerProvider = {
  id: string
  category: string
  provider: string | null
  name: string
  status: "active" | "inactive" | string
  from_email: string | null
  from_name: string | null
  api_key_hint: string | null
  api_key_present: boolean
  /** Shipping rows only: Delhivery's test (staging) or live host. */
  mode?: "test" | "live" | null
  created_at: string | null
  updated_at: string | null
}

export type PartnerProviderCategory = {
  category: string
  mode: "default" | "own"
  provider: string | null
  provider_id: string | null
  can_own: boolean
}

/** Which model answers in the assistant. `provided` is JYT's to set, read only here. */
export type PartnerAiAssistant = {
  model: string
  source: "own" | "jyt" | "standard"
  period: { start: string; end: string }
  provided: { enabled: boolean; limit_usd: number; limit_reached: boolean; questions: number; cost_usd: number }
  own: { provider: PartnerProvider; problem: string | null; questions: number; cost_usd: number } | null
}

export type PartnerProvidersResponse = {
  /** Missing on a server that is not updated yet. */
  ai_assistant?: PartnerAiAssistant
  providers: PartnerProvider[]
  categories: PartnerProviderCategory[]
}

export type SaveEmailProviderPayload = {
  category: "email"
  provider: "resend"
  api_key: string
  from_email: string
  from_name?: string | null
}

/** #343 — the partner's own Delhivery account, on their dedicated server only. */
export type SaveShippingProviderPayload = {
  category: "shipping"
  provider: "delhivery"
  api_key: string
  mode: "test" | "live"
}

/** The partner's own Claude key, for their assistant. */
export type SaveAiProviderPayload = { category: "ai"; provider: "anthropic"; api_key: string }

export type SavePartnerProviderPayload =
  | SaveEmailProviderPayload
  | SaveShippingProviderPayload
  | SaveAiProviderPayload

export type UpdateEmailProviderPayload = {
  api_key?: string
  from_email?: string
  from_name?: string | null
  mode?: "test" | "live"
  status?: "active" | "inactive"
}

const PROVIDERS_QUERY_KEY = ["partner-providers"] as const

const invalidate = () => queryClient.invalidateQueries({ queryKey: PROVIDERS_QUERY_KEY })

export const usePartnerProviders = () =>
  useQuery({
    queryKey: PROVIDERS_QUERY_KEY,
    queryFn: () =>
      sdk.client.fetch<PartnerProvidersResponse>("/partners/providers", { method: "GET" }),
  })

/** Add the partner's own account for a category, or replace the saved one. */
export const useSavePartnerProvider = () =>
  useMutation({
    mutationFn: (body: SavePartnerProviderPayload) =>
      sdk.client.fetch<{ provider: PartnerProvider }>("/partners/providers", {
        method: "POST",
        body,
      }),
    onSuccess: invalidate,
  })

export const useUpdatePartnerProvider = () =>
  useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateEmailProviderPayload }) =>
      sdk.client.fetch<{ provider: PartnerProvider }>(
        `/partners/providers/${encodeURIComponent(id)}`,
        { method: "POST", body }
      ),
    onSuccess: invalidate,
  })

/** Remove the partner's own account: that category goes back to JYT's default. */
export const useDeletePartnerProvider = () =>
  useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ id: string; deleted: boolean }>(
        `/partners/providers/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      ),
    onSuccess: invalidate,
  })
