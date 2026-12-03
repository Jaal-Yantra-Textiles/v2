import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { partnerIncomingDeliveriesQueryKeys } from "./partner-incoming-deliveries"

/**
 * #2732 — a producer buys materials from another partner.
 *
 * These are the orders where THIS partner is the buyer. The supplier's side of
 * the same order is `partner-inventory-orders`; the receipt is
 * `partner-incoming-deliveries`.
 */
export const partnerPurchasesQueryKeys = queryKeysFactory("partner-purchases" as const)
export const purchaseSuppliersQueryKeys = queryKeysFactory("partner-purchase-suppliers" as const)

export type PurchaseLine = {
  id: string
  inventory_item_id: string | null
  title: string | null
  unit_of_measure: string | null
  quantity: number
  price: number
  received: number
}

export type Purchase = {
  id: string
  status: string
  currency_code: string
  total_price: number
  quantity: number
  order_date: string | null
  expected_delivery_date: string | null
  created_at: string
  notes: string | null
  supplier: { id: string; name: string | null } | null
  lines: PurchaseLine[]
}

export type PurchaseSupplier = { id: string; name: string; handle: string | null; logo: string | null }

export type PurchaseSuppliersResponse = {
  producer: boolean
  has_warehouse: boolean
  suppliers: PurchaseSupplier[]
}

export type SupplierMaterial = {
  id: string
  title: string
  sku: string | null
  thumbnail: string | null
  unit: string | null
  color: string | null
}

export type CreatePurchasePayload = {
  supplier_partner_id: string
  order_lines: { inventory_item_id: string; quantity: number; price: number }[]
  currency_code?: string
  expected_delivery_date?: string
  notes?: string
}

type QOpts<T> = Omit<UseQueryOptions<T, FetchError, T, QueryKey>, "queryFn" | "queryKey">

export const usePartnerPurchases = (
  params: { limit?: number; offset?: number } = {},
  options?: QOpts<{ purchases: Purchase[]; count: number }>
) => {
  const qs = new URLSearchParams()
  if (params.limit != null) qs.set("limit", String(params.limit))
  if (params.offset != null) qs.set("offset", String(params.offset))
  const { data, ...rest } = useQuery({
    queryKey: partnerPurchasesQueryKeys.list(params),
    queryFn: async () =>
      sdk.client.fetch<{ purchases: Purchase[]; count: number }>(
        `/partners/purchases${qs.toString() ? `?${qs}` : ""}`,
        { method: "GET" }
      ),
    ...options,
  })
  return { ...rest, purchases: data?.purchases ?? [], count: data?.count ?? 0 }
}

export const usePartnerPurchase = (id: string, options?: QOpts<{ purchase: Purchase }>) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerPurchasesQueryKeys.detail(id),
    queryFn: async () =>
      sdk.client.fetch<{ purchase: Purchase }>(`/partners/purchases/${id}`, { method: "GET" }),
    enabled: !!id,
    ...options,
  })
  return { ...rest, purchase: data?.purchase }
}

export const usePurchaseSuppliers = (options?: QOpts<PurchaseSuppliersResponse>) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseSuppliersQueryKeys.list(),
    queryFn: async () =>
      sdk.client.fetch<PurchaseSuppliersResponse>(`/partners/purchases/suppliers`, { method: "GET" }),
    ...options,
  })
  return {
    ...rest,
    producer: data?.producer ?? false,
    has_warehouse: data?.has_warehouse ?? false,
    suppliers: data?.suppliers ?? [],
  }
}

export const useSupplierMaterials = (
  supplierId: string | undefined,
  options?: QOpts<{ materials: SupplierMaterial[] }>
) => {
  const { data, ...rest } = useQuery({
    queryKey: purchaseSuppliersQueryKeys.detail(supplierId ?? "", { materials: true }),
    queryFn: async () =>
      sdk.client.fetch<{ materials: SupplierMaterial[] }>(
        `/partners/purchases/suppliers/${supplierId}/materials`,
        { method: "GET" }
      ),
    enabled: !!supplierId,
    ...options,
  })
  return { ...rest, materials: data?.materials ?? [] }
}

export const useCreatePartnerPurchase = (
  options?: UseMutationOptions<{ purchase: Purchase }, FetchError, CreatePurchasePayload>
) => {
  return useMutation({
    mutationFn: async (payload) =>
      sdk.client.fetch<{ purchase: Purchase }>(`/partners/purchases`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerPurchasesQueryKeys.all })
      // A new purchase is a delivery on its way to this partner.
      queryClient.invalidateQueries({ queryKey: partnerIncomingDeliveriesQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })
}
