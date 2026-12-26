import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/**
 * #3062 — for a shop on a dedicated server: products a JYT maker makes and
 * ships, and where such an order stands. `products` and `orders` are shop
 * routes, so these calls go to the partner's own server.
 */
export type MakerAgreement = {
  id: string
  title: string
  maker_partner_id: string
  unit_price: number
  paid_by: "partner" | "jyt"
}

export type ProductMakerItem = { item_id: string; title: string | null; maker_partner_id: string | null }

const itemKey = (productId: string) => ["product-maker-item", productId]

export const useProductMakerItem = (productId: string, enabled: boolean) =>
  useQuery({
    queryKey: itemKey(productId),
    queryFn: () =>
      sdk.client.fetch<{ maker_item: ProductMakerItem | null; available: MakerAgreement[] }>(
        `/partners/products/${productId}/maker-item`,
        { method: "GET" }
      ),
    enabled,
    retry: false,
  })

export const useSetProductMakerItem = (productId: string) =>
  useMutation({
    mutationFn: (itemId: string | null) =>
      sdk.client.fetch<{ maker_item: ProductMakerItem | null }>(`/partners/products/${productId}/maker-item`, {
        method: itemId ? "POST" : "DELETE",
        ...(itemId ? { body: { item_id: itemId } } : {}),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: itemKey(productId) }),
  })

export type MakerHubOrder = {
  id: string
  status: "awaiting_funds" | "released" | "accepted" | "label_booked" | "shipped" | "delivered" | "canceled"
  maker_paid_by: "partner" | "jyt"
  maker_paid_confirmed_at: string | null
  needs: number
  carrier: string | null
  awb: string | null
  tracking_url: string | null
}

export type MakerShipping =
  | { ships_from_maker: false }
  | {
      ships_from_maker: true
      state: "pending" | "sent" | "refused" | "canceled"
      last_error: string | null
      mixed: boolean
      waiting_for_balance: boolean
      balance_needed: number
      pay_the_maker: boolean
      orders: MakerHubOrder[]
      fulfilment_error: string | null
    }

const shippingKey = (orderId: string) => ["order-maker-shipping", orderId]

export const useOrderMakerShipping = (orderId: string, enabled: boolean) =>
  useQuery({
    queryKey: shippingKey(orderId),
    queryFn: () =>
      sdk.client.fetch<{ maker_shipping: MakerShipping }>(`/partners/orders/${orderId}/maker-shipping`, {
        method: "GET",
      }),
    enabled,
    retry: false,
  })

/** Ask JYT now instead of waiting for the next 10-minute check. */
export const useCheckOrderMakerShipping = (orderId: string) =>
  useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ maker_shipping: MakerShipping }>(`/partners/orders/${orderId}/maker-shipping`, {
        method: "POST",
        body: {},
      }),
    onSuccess: (data) => queryClient.setQueryData(shippingKey(orderId), data),
  })
