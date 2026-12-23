import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import type { CreditEmailOutcome, GiveCreditBody, StoreCredit } from "../../lib/store-credit"

/**
 * Store credit this partner gives for their own store
 * (`/partners/store-credits`), and their yes/no to JYT's network credit
 * (`/partners/store-credit-settings`).
 *
 * A give has two calls: `preview: true` writes nothing and returns the exact
 * email; the real one must carry `confirm: true`, and an `idempotency_key` so
 * a retry after a dropped connection cannot give the credit twice. A partner
 * can give a limited number of credits a day (HTTP 429 after that).
 */

const LIST_KEY = ["partner-store-credits"] as const
const SETTINGS_KEY = ["partner-store-credit-settings"] as const

/** The most rows the list route returns in one call. */
export const STORE_CREDITS_PAGE = 200

export type StoreCreditList = { store_credits: StoreCredit[]; count: number; limit: number; offset: number }

export const useStoreCredits = () =>
  useQuery({
    queryKey: LIST_KEY,
    queryFn: () =>
      sdk.client.fetch<StoreCreditList>("/partners/store-credits", {
        method: "GET",
        query: { limit: STORE_CREDITS_PAGE },
      }),
    staleTime: 0,
  })

/** What `preview: true` returns: nothing was written. */
export type StoreCreditPreview = {
  preview: true
  given: false
  grant: {
    customer_email: string
    amount: number
    currency_code: string
    scope: "network" | "partner"
    partner_id: string | null
    funded_by: "jyt" | "partner"
    /** The store the credit works in. */
    spendable_at: string | null
    expires_at: string | null
    note: string | null
  }
  /** Only the address that was typed. The server says nothing else about it. */
  customer: { email: string }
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

/** What a real give returns. */
export type StoreCreditGiven = {
  preview: false
  given: true
  /** True when this exact give was already made (a retry): nothing new was given, no second email. */
  replayed?: boolean
  grant: StoreCredit
  customer: { email: string }
  email: CreditEmailOutcome
  warnings: string[]
}

export const usePreviewStoreCredit = () =>
  useMutation<StoreCreditPreview, Error, GiveCreditBody>({
    mutationFn: (body) =>
      sdk.client.fetch<StoreCreditPreview>("/partners/store-credits", {
        method: "POST",
        body: { ...body, preview: true },
      }),
  })

export const useGiveStoreCredit = () =>
  useMutation<StoreCreditGiven, Error, GiveCreditBody & { idempotency_key: string }>({
    mutationFn: (body) =>
      sdk.client.fetch<StoreCreditGiven>("/partners/store-credits", {
        method: "POST",
        body: { ...body, confirm: true },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: LIST_KEY }),
  })

export type StoreCreditVoided = {
  preview: boolean
  voided: boolean
  already_voided: boolean
  grant: StoreCredit
  cancelled_amount: number
}

export const useVoidStoreCredit = () =>
  useMutation<StoreCreditVoided, Error, { id: string }>({
    mutationFn: ({ id }) =>
      sdk.client.fetch<StoreCreditVoided>(`/partners/store-credits/${id}/void`, {
        method: "POST",
        body: { confirm: true },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: LIST_KEY }),
  })

export type StoreCreditSettings = { accepts_network_credit: boolean }

export const useStoreCreditSettings = () =>
  useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async () => {
      const res = await sdk.client.fetch<{ store_credit_settings: StoreCreditSettings }>(
        "/partners/store-credit-settings",
        { method: "GET" }
      )
      return res.store_credit_settings
    },
    staleTime: 0,
  })

export const useUpdateStoreCreditSettings = () =>
  useMutation<StoreCreditSettings, Error, boolean>({
    mutationFn: async (accepts) => {
      const res = await sdk.client.fetch<{ store_credit_settings: StoreCreditSettings }>(
        "/partners/store-credit-settings",
        { method: "POST", body: { accepts_network_credit: accepts } }
      )
      return res.store_credit_settings
    },
    // The server answers with what it stored; show that, not what was pressed.
    onSuccess: (data) => queryClient.setQueryData(SETTINGS_KEY, data),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SETTINGS_KEY }),
  })
