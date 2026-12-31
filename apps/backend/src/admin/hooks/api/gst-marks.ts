import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"

/** The staff mark that makes a handmade shawl 5% GST at any price. */
export type HandmadeShawl = {
  product_id: string
  shawl: boolean
  hs_code: string | null
  confirmed: boolean
  confirmed_at: string | null
  confirmed_by: string | null
  note: string | null
  gst_5_at_any_price: boolean
  partner_says: boolean | null
  partner_said_at: string | null
}

export type ShawlToReview = {
  product_id: string
  title: string
  status: string
  hs_code: string | null
  highest_price: number
  stores: string[]
  partner_says: boolean | null
  marked_but_wrong_hsn: boolean
}

const SHAWLS = "handmade-shawls"

export const useHandmadeShawl = (productId: string) =>
  useQuery({
    queryKey: [SHAWLS, "product", productId],
    queryFn: () =>
      sdk.client.fetch<{ handmade_shawl: HandmadeShawl }>(`/admin/products/${productId}/handmade-shawl`),
  })

export const useSetHandmadeShawl = (productId: string) => {
  const client = useQueryClient()
  return useMutation<{ handmade_shawl: HandmadeShawl }, FetchError, { handmade: boolean; note?: string }>({
    mutationFn: (body) =>
      sdk.client.fetch(`/admin/products/${productId}/handmade-shawl`, { method: "POST", body }),
    onSuccess: () => client.invalidateQueries({ queryKey: [SHAWLS] }),
  })
}

export const useShawlsToReview = (page: { limit: number; offset: number }) =>
  useQuery({
    queryKey: [SHAWLS, "review", page],
    queryFn: () =>
      sdk.client.fetch<{ products: ShawlToReview[]; count: number }>("/admin/handmade-shawls", { query: page }),
    placeholderData: (previous) => previous,
  })

/** Staff say JYT is the seller of an order placed on a partner's store. */
export type JytSeller = {
  order_id: string
  own_store: boolean
  marked: boolean
  reason: string | null
  marked_by: string | null
  marked_at: string | null
  blockers: string[]
}

const SELLER = "order-jyt-seller"

export const useJytSeller = (orderId: string) =>
  useQuery({
    queryKey: [SELLER, orderId],
    queryFn: () => sdk.client.fetch<{ jyt_seller: JytSeller }>(`/admin/orders/${orderId}/jyt-seller`),
  })

export const useMarkJytSeller = (orderId: string) => {
  const client = useQueryClient()
  return useMutation<{ jyt_seller: JytSeller }, FetchError, { jyt_is_seller: boolean; reason?: string }>({
    mutationFn: (body) => sdk.client.fetch(`/admin/orders/${orderId}/jyt-seller`, { method: "POST", body }),
    onSuccess: () => client.invalidateQueries({ queryKey: [SELLER, orderId] }),
  })
}
