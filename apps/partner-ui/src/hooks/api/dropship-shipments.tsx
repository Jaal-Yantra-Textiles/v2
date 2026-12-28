import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/**
 * #2732 "Ship for a seller" — orders this partner packs and ships for another
 * partner's store (drop-ship). The backend sends only items, ship-to and label
 * state: no prices, no payment.
 */
export type SupplierShipmentStatus = "new" | "accepted" | "label_booked" | "shipped" | "delivered"

export type SupplierShipment = {
  order_id: string
  display_id: number | null
  /** #3062 — set for an order from a seller's own server (`source: "link"`): the seller's order number. */
  display_ref?: string | null
  source?: "link"
  /** #3062 — only on such an order: what you are paid for it and by whom. */
  pay?: { amount: number; currency: "inr"; paid_by: "seller" | "jyt"; confirmed_at: string | null; note: string }
  created_at: string
  seller_name: string | null
  ship_from: { location_id: string; name: string }
  ship_to: {
    name: string
    company: string | null
    address_1: string | null
    address_2: string | null
    city: string | null
    province: string | null
    postal_code: string | null
    country_code: string | null
    phone: string | null
  }
  items: Array<{ title: string; variant_title: string | null; quantity: number; thumbnail: string | null }>
  status: SupplierShipmentStatus
  accepted_at: string | null
  can_accept: boolean
  can_book: boolean
  blocked_reason: string | null
  shipment: {
    fulfillment_id: string
    carrier: string | null
    awb: string | null
    tracking_url: string | null
    booked_at: string | null
    shipped_at: string | null
    delivered_at: string | null
  } | null
}

export type BookSupplierLabelInput = {
  carrier: string
  weight_grams: number
  dimensions_cm?: { length: number; width: number; height: number }
}

export type SupplierLabel = { label_url: string; tracking_number: string; packing_slip: unknown }

const BASE = "/partners/dropship-shipments"
const keys = {
  list: ["dropship-shipments"] as const,
  detail: (orderId: string) => ["dropship-shipments", orderId] as const,
}

export const useSupplierShipments = () => {
  const { data, ...rest } = useQuery({
    queryKey: keys.list,
    queryFn: () => sdk.client.fetch<{ shipments: SupplierShipment[]; count: number }>(BASE, { method: "GET" }),
  })
  return { ...rest, shipments: data?.shipments ?? [] }
}

export const useSupplierShipment = (orderId: string) => {
  const { data, ...rest } = useQuery({
    queryKey: keys.detail(orderId),
    queryFn: () => sdk.client.fetch<{ shipment: SupplierShipment }>(`${BASE}/${orderId}`, { method: "GET" }),
    enabled: !!orderId,
  })
  return { ...rest, shipment: data?.shipment ?? null }
}

const refresh = (orderId: string) => {
  queryClient.invalidateQueries({ queryKey: keys.list })
  queryClient.invalidateQueries({ queryKey: keys.detail(orderId) })
}

/** The supplier confirms they will pack it. Books nothing. */
export const useAcceptSupplierShipment = (orderId: string) =>
  useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ shipment: SupplierShipment }>(`${BASE}/${orderId}/accept`, { method: "POST" }),
    onSuccess: () => refresh(orderId),
  })

/** The maker cannot take it (before a label only). The seller reads the reason. */
export const useDeclineSupplierShipment = (orderId: string) =>
  useMutation({
    mutationFn: (reason: string) =>
      sdk.client.fetch<{ declined: boolean; order_id: string }>(`${BASE}/${orderId}/decline`, {
        method: "POST",
        body: { reason },
      }),
    onSuccess: () => refresh(orderId),
  })

export const useBookSupplierLabel = (orderId: string) =>
  useMutation({
    mutationFn: (body: BookSupplierLabelInput) =>
      sdk.client.fetch<{ shipment: SupplierShipment }>(`${BASE}/${orderId}/label`, { method: "POST", body }),
    onSuccess: () => refresh(orderId),
  })

/** Fetched on click (the request may hit the live carrier). */
export const fetchSupplierLabel = (orderId: string) =>
  sdk.client.fetch<SupplierLabel>(`${BASE}/${orderId}/label`, { method: "GET" })
