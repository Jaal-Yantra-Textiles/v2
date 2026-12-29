import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * #2943 — orders for the partner's own customers, built as drafts. The same
 * `/partners/draft-orders` API the iOS and Android apps use: create a draft
 * (a buyer + lines), change its lines, then turn it into a real order and take
 * payment on the order's own page.
 */
export const partnerDraftOrdersQueryKeys = queryKeysFactory("partner-draft-orders" as const)

export type DraftOrderLine = {
  id: string
  title?: string | null
  subtitle?: string | null
  thumbnail?: string | null
  quantity: number
  unit_price: number
  total?: number | null
}

export type PartnerDraftOrder = {
  id: string
  display_id?: number | null
  status?: string | null
  email?: string | null
  currency_code: string
  created_at?: string
  total?: number | null
  subtotal?: number | null
  tax_total?: number | null
  shipping_total?: number | null
  metadata?: Record<string, any> | null
  customer?: {
    id: string
    email?: string | null
    first_name?: string | null
    last_name?: string | null
    phone?: string | null
    company_name?: string | null
  } | null
  shipping_address?: Record<string, any> | null
  items?: DraftOrderLine[]
  item_subtotal?: number | null
  discount_total?: number | null
  shipping_methods?: {
    id: string
    name: string
    amount: number
    shipping_option_id?: string | null
  }[]
  promotions?: { id: string; code: string }[]
}

export type DraftCustomerInput = {
  id?: string
  type?: "individual" | "business"
  email?: string
  first_name?: string
  last_name?: string
  phone?: string
  company_name?: string
  gstin?: string
}

export type DraftItemInput =
  | { variant_id: string; quantity: number; unit_price?: number }
  | {
      new_product: { title: string; price: number }
      quantity: number
      unit_price?: number
    }

export type CreateDraftOrderBody = {
  customer: DraftCustomerInput
  items: DraftItemInput[]
  shipping_address?: Record<string, string>
  note?: string
}

export type EditDraftItemsBody = {
  add?: DraftItemInput[]
  update?: { id: string; quantity?: number; unit_price?: number }[]
}

/** The buyer's name as the list shows it. */
export const draftBuyerName = (d: PartnerDraftOrder): string => {
  const company = d.metadata?.company_name || d.customer?.company_name
  if (company) return String(company)
  const name = [d.customer?.first_name, d.customer?.last_name].filter(Boolean).join(" ")
  return name || d.customer?.email || d.email || "—"
}

export const usePartnerDraftOrders = (params?: { limit?: number; offset?: number }) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerDraftOrdersQueryKeys.list(params),
    queryFn: () =>
      sdk.client.fetch<{ draft_orders: PartnerDraftOrder[]; count: number }>(
        "/partners/draft-orders",
        { method: "GET", query: params }
      ),
  })
  return { ...rest, draft_orders: data?.draft_orders ?? [], count: data?.count ?? 0 }
}

export const usePartnerDraftOrder = (id: string) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerDraftOrdersQueryKeys.detail(id),
    queryFn: () =>
      sdk.client.fetch<{ draft_order: PartnerDraftOrder }>(`/partners/draft-orders/${id}`, {
        method: "GET",
      }),
    enabled: !!id,
  })
  return { ...rest, draft_order: data?.draft_order }
}

const invalidateDrafts = async (id?: string) => {
  await queryClient.invalidateQueries({ queryKey: partnerDraftOrdersQueryKeys.lists() })
  if (id) {
    await queryClient.invalidateQueries({ queryKey: partnerDraftOrdersQueryKeys.detail(id) })
  }
}

export const useCreatePartnerDraftOrder = () =>
  useMutation<{ draft_order: PartnerDraftOrder }, FetchError, CreateDraftOrderBody>({
    mutationFn: (body) =>
      sdk.client.fetch("/partners/draft-orders", { method: "POST", body }),
    onSuccess: () => invalidateDrafts(),
  })

export const useEditPartnerDraftItems = (id: string) =>
  useMutation<{ draft_order: PartnerDraftOrder }, FetchError, EditDraftItemsBody>({
    mutationFn: (body) =>
      sdk.client.fetch(`/partners/draft-orders/${id}/items`, { method: "POST", body }),
    onSuccess: () => invalidateDrafts(id),
  })

/** One change made inside a draft's edit: the path under `/edit`, and what to send. */
export type DraftEditChange = {
  path: string
  method?: "POST" | "DELETE"
  body?: Record<string, unknown>
}

/**
 * Medusa changes a draft in three steps: open an edit, change it, confirm it.
 * Here they are one press. An edit left open somewhere else is thrown away
 * first, and a change that is refused takes its own edit with it, so the draft
 * is never left locked.
 */
export const applyDraftChange = async (id: string, change: DraftEditChange) => {
  const edit = `/partners/draft-orders/${id}/edit`
  const discard = () => sdk.client.fetch(edit, { method: "DELETE" }).catch(() => undefined)
  await discard()
  await sdk.client.fetch(edit, { method: "POST" })
  try {
    await sdk.client.fetch(`${edit}${change.path}`, {
      method: change.method ?? "POST",
      ...(change.body ? { body: change.body } : {}),
    })
    await sdk.client.fetch(`${edit}/confirm`, { method: "POST" })
  } catch (e) {
    await discard()
    throw e
  }
}

export const useChangePartnerDraft = (id: string) =>
  useMutation<void, FetchError, DraftEditChange>({
    mutationFn: (change) => applyDraftChange(id, change),
    onSuccess: () => invalidateDrafts(id),
  })

export const useConvertPartnerDraftOrder = (id: string) =>
  useMutation<{ order: { id: string; display_id?: number } }, FetchError, void>({
    mutationFn: () =>
      sdk.client.fetch(`/partners/draft-orders/${id}/convert`, { method: "POST" }),
    onSuccess: async () => {
      await invalidateDrafts(id)
      // The new order shows in the order lists.
      await queryClient.invalidateQueries({ queryKey: ["orders"] })
    },
  })

export const useDeletePartnerDraftOrder = (id: string) =>
  useMutation<{ id: string; deleted: boolean }, FetchError, void>({
    mutationFn: () =>
      sdk.client.fetch(`/partners/draft-orders/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateDrafts(),
  })
