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
  /** The one in use. Missing on a server that is not updated yet: one account each. */
  is_default?: boolean
  needs_attention?: boolean
  last_check?: { ok: boolean; message: string; at: string | null } | null
  /** Shipping rows only: Delhivery's test (staging) or live host. */
  mode?: "test" | "live" | null
  /** Social sign-in rows only: the app's public ID. */
  client_id?: string | null
  created_at: string | null
  updated_at: string | null
}

export type PartnerProviderStatus = "own" | "default" | "needs_attention" | "not_set_up" | "not_available"

export type PartnerProviderCategory = {
  category: string
  mode: "default" | "own"
  /** Missing on a server that is not updated yet. */
  status?: PartnerProviderStatus
  provider: string | null
  provider_id: string | null
  can_own: boolean
  /** JYT's account answers when the partner has none of their own. */
  jyt_default?: boolean
  /** ai only: Claude provided by JYT. */
  jyt_provided?: { on: boolean; name: string; note?: string }
  /** payment only: each way buyers can pay, and whose account it is. Missing on an older server. */
  methods?: PartnerPaymentMethod[]
  /** payment only: the partner's own accounts, all an older server sends. */
  accounts?: { provider: string; name: string; ready: boolean; mode: "test" | "live" | null }[]
  /** social_login only: Google and Facebook work side by side, each with its own account in use. */
  apps?: {
    provider: SocialSignInProvider
    status: PartnerProviderStatus
    provider_id: string | null
    jyt_default: boolean
  }[]
}

export type PartnerPaymentMethod = {
  provider: string
  name: string
  owner: "own" | "jyt"
  /** Buyers can use it at checkout now; in test mode no real money moves. */
  ready: boolean
  mode: "test" | "live" | null
  reason: "test" | "unfinished" | "not_at_checkout" | "no_answer" | null
}

export type SocialSignInProvider = "google" | "facebook"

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
  /** The address to paste into the partner's own Google or Facebook app. */
  social_callback_url?: string
}

export type SaveEmailProviderPayload = {
  category: "email"
  provider: "resend"
  api_key: string
  from_email: string
  from_name?: string | null
  make_default?: boolean
}

/** The partner's own Delhivery account, for their own shop's parcels. */
export type SaveShippingProviderPayload = {
  category: "shipping"
  provider: "delhivery"
  api_key: string
  mode: "test" | "live"
  make_default?: boolean
}

/** The partner's own Claude key, for their assistant. */
export type SaveAiProviderPayload = {
  category: "ai"
  provider: "anthropic"
  api_key: string
  make_default?: boolean
}

/** The partner's own Google or Facebook app, for buyers signing in. */
export type SaveSocialProviderPayload = {
  category: "social_login"
  provider: SocialSignInProvider
  client_id: string
  api_key: string
  make_default?: boolean
}

export type SavePartnerProviderPayload =
  | SaveEmailProviderPayload
  | SaveShippingProviderPayload
  | SaveAiProviderPayload
  | SaveSocialProviderPayload

export type UpdateEmailProviderPayload = {
  api_key?: string
  from_email?: string
  from_name?: string | null
  mode?: "test" | "live"
  client_id?: string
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

/** Add an account. The ones already there stay. */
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

/** Use this account from now on. */
export const useMakeDefaultPartnerProvider = () =>
  useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ provider: PartnerProvider }>(`/partners/providers/${encodeURIComponent(id)}/default`, {
        method: "POST",
        body: {},
      }),
    onSuccess: invalidate,
  })

/** Ask the provider whether the saved key works. Sends and books nothing. */
export const useTestPartnerProvider = () =>
  useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ check: { ok: boolean; message: string }; provider: PartnerProvider }>(
        `/partners/providers/${encodeURIComponent(id)}/test`,
        { method: "POST", body: {} }
      ),
    onSuccess: invalidate,
  })

/** Remove an account. The next one takes over, else JYT's default. */
export const useDeletePartnerProvider = () =>
  useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ id: string; deleted: boolean; kept_for_open_parcels?: boolean }>(
        `/partners/providers/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      ),
    onSuccess: invalidate,
  })
