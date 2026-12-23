import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { queryKeysFactory } from "../../lib/query-key-factory"
import type { AdminGiveBody, AdminStoreCredit } from "../../lib/store-credit"

/**
 * Store credit given to customers (`/admin/store-credits`): network credit
 * JYT pays for, or credit for one partner's store that the partner pays for.
 *
 * A give has two calls: `preview: true` writes nothing and returns the exact
 * email; the real one must carry `confirm: true`. Same for a void.
 */

const STORE_CREDITS_QUERY_KEY = "store-credits" as const
export const storeCreditQueryKeys = queryKeysFactory(STORE_CREDITS_QUERY_KEY)

/** The most rows the list route returns in one call. */
export const STORE_CREDITS_PAGE = 200

export type AdminStoreCreditList = {
  store_credits: AdminStoreCredit[]
  count: number
  limit: number
  offset: number
}

export const useStoreCredits = (query: { partner_id?: string } = {}) => {
  const { data, ...rest } = useQuery({
    queryKey: storeCreditQueryKeys.list(query),
    queryFn: () =>
      sdk.client.fetch<AdminStoreCreditList>("/admin/store-credits", {
        method: "GET",
        query: { limit: STORE_CREDITS_PAGE, ...(query.partner_id ? { partner_id: query.partner_id } : {}) },
      }),
    placeholderData: keepPreviousData,
  })
  return { ...data, ...rest }
}

/** Partner names for the rows on screen. The list carries only `partner_id`. */
export const useStoreCreditPartnerNames = () => {
  const { data } = useQuery({
    queryKey: [STORE_CREDITS_QUERY_KEY, "partner-names"],
    queryFn: () =>
      sdk.client.fetch<{ partners: { id: string; name: string; handle: string }[] }>("/admin/partners", {
        query: { limit: 200, fields: "id,name,handle" },
      }),
    staleTime: 5 * 60 * 1000,
  })
  const names = new Map<string, string>()
  for (const p of data?.partners ?? []) names.set(p.id, p.name || p.handle || p.id)
  return names
}

/** What `preview: true` returns: nothing was written. */
export type AdminStoreCreditPreview = {
  preview: true
  given: false
  grant: {
    customer_email: string
    amount: number
    currency_code: string
    scope: "network" | "partner"
    partner_id: string | null
    funded_by: "jyt" | "partner"
    spendable_at: string | null
    expires_at: string | null
    note: string | null
  }
  customer: { id: string | null; email: string; exists: boolean; has_account: boolean; would_create: boolean }
  email: {
    to: string
    would_send: boolean
    reason: string | null
    subject: string
    html: string
    from: string
    template_source: "live" | "repo"
  }
}

export type AdminStoreCreditGiven = {
  preview: false
  given: true
  /** True when this exact give was already made (a retry): nothing new was given, no second email. */
  replayed?: boolean
  grant: AdminStoreCredit
  customer: { id: string; email: string; created: boolean; has_account: boolean }
  email: { sent: boolean; to: string | null; reason: string | null }
  warnings: string[]
}

export const usePreviewStoreCredit = () =>
  useMutation<AdminStoreCreditPreview, Error, AdminGiveBody>({
    mutationFn: (body) =>
      sdk.client.fetch<AdminStoreCreditPreview>("/admin/store-credits", {
        method: "POST",
        body: { ...body, preview: true },
      }),
  })

export const useGiveStoreCredit = () => {
  const queryClient = useQueryClient()
  return useMutation<AdminStoreCreditGiven, Error, AdminGiveBody & { idempotency_key: string }>({
    mutationFn: (body) =>
      sdk.client.fetch<AdminStoreCreditGiven>("/admin/store-credits", {
        method: "POST",
        body: { ...body, confirm: true },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: storeCreditQueryKeys.lists() }),
  })
}

export type AdminStoreCreditVoided = {
  preview: boolean
  voided: boolean
  already_voided: boolean
  grant: AdminStoreCredit
  cancelled_amount: number
}

export const useVoidStoreCredit = () => {
  const queryClient = useQueryClient()
  return useMutation<AdminStoreCreditVoided, Error, { id: string; reason?: string }>({
    mutationFn: ({ id, reason }) =>
      sdk.client.fetch<AdminStoreCreditVoided>(`/admin/store-credits/${id}/void`, {
        method: "POST",
        body: { confirm: true, ...(reason ? { reason } : {}) },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: storeCreditQueryKeys.lists() }),
  })
}
