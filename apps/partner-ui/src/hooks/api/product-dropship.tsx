import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { productsQueryKeys } from "./products"

/** #2745 — drop-ship a product from a supplier partner. */
export type DropshipState = {
  supplier_partner_id: string
  supplier_name: string
  location_id: string
  shipping_profile_id: string
  previous_shipping_profile_id: string | null
  enabled_at: string
  /** #2732 — what the maker is paid per order. Absent = your 20% cut. */
  supplier_pay?: SupplierPayRule
}

/** Your cut of the item price (15–20%), or a fixed ₹ price per piece for the maker. */
export type SupplierPayRule = { mode: "cut"; cut_percent: number } | { mode: "fixed"; amount: number }

export type EnableDropshipResponse = {
  dropship: DropshipState
  pickup: { registered: boolean; name: string | null; error: string | null }
}

const key = (productId: string) => ["product-dropship", productId]

export const useProductDropship = (productId: string) => {
  const { data, ...rest } = useQuery({
    queryKey: key(productId),
    queryFn: () =>
      sdk.client.fetch<{ dropship: DropshipState | null }>(`/partners/products/${productId}/dropship`, {
        method: "GET",
      }),
  })
  return { ...rest, dropship: data?.dropship ?? null }
}

const invalidate = (productId: string) => {
  queryClient.invalidateQueries({ queryKey: key(productId) })
  queryClient.invalidateQueries({ queryKey: productsQueryKeys.detail(productId) })
}

export const useEnableDropship = (productId: string) =>
  useMutation({
    mutationFn: (input: { supplier_partner_id: string; supplier_pay?: SupplierPayRule }) =>
      sdk.client.fetch<EnableDropshipResponse>(`/partners/products/${productId}/dropship`, {
        method: "POST",
        body: input,
      }),
    onSuccess: () => invalidate(productId),
  })

export const useDisableDropship = (productId: string) =>
  useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ dropship: null }>(`/partners/products/${productId}/dropship`, { method: "DELETE" }),
    onSuccess: () => invalidate(productId),
  })
