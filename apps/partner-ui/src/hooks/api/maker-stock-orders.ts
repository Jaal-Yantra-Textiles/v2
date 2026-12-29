import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { JYT_BALANCE_QUERY_KEY } from "./jyt-balance"

/** #3062: pieces a seller buys from a maker they have an agreement with, for their own stock. */
export type MakerStockItem = {
  id: string
  title: string | null
  maker_partner_id: string
  maker_name: string | null
  unit_price: number
  currency_code: string
  /** `partner`: the seller pays the maker directly. `jyt`: JYT pays from the seller's balance. */
  paid_by: "partner" | "jyt"
}

export type MakerStockOrder = {
  id: string
  reference_id: string
  maker_name: string | null
  status: string
  maker_paid_by: "partner" | "jyt"
  maker_paid_confirmed_at: string | null
  lines: Array<{ title?: string | null; quantity: number; unit_price?: number }>
  maker_pay: number
  courier_estimate: number
  charged_amount: number | null
  needs: number
  carrier: string | null
  awb: string | null
  tracking_url: string | null
  delivered_at: string | null
  declined_at: string | null
  decline_reason: string | null
  stock_received_at: string | null
  stock_added: boolean | null
  stock_note: string | null
}

export type MakerStockQuote = {
  currency_code: string
  quantity: number
  unit_price: number
  maker_pay: number
  maker_paid_by: "partner" | "jyt"
  courier_estimate: number
  courier_included: boolean
  needs: number
  available: number
  covered: boolean
}

export type StockAddress = {
  name: string
  phone: string
  address_1: string
  address_2?: string
  city: string
  state: string
  pincode: string
}

const KEY = ["maker-stock-orders"] as const

export const useMakerStockOrders = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      sdk.client.fetch<{ stock_orders: MakerStockOrder[]; items: MakerStockItem[] }>("/partners/maker-stock-orders", {
        method: "GET",
      }),
  })

/** What buying would cost, asked again whenever the pieces change. Writes nothing. */
export const useMakerStockQuote = (itemId: string, quantity: number) =>
  useQuery<{ quote: MakerStockQuote }, FetchError>({
    queryKey: [...KEY, "quote", itemId, quantity],
    enabled: !!itemId && quantity > 0,
    retry: false,
    staleTime: 0,
    queryFn: () =>
      sdk.client.fetch(`/partners/maker-stock-orders/quote?item_id=${encodeURIComponent(itemId)}&quantity=${quantity}`, {
        method: "GET",
      }),
  })

const refresh = async () => {
  await queryClient.invalidateQueries({ queryKey: KEY })
  await queryClient.invalidateQueries({ queryKey: JYT_BALANCE_QUERY_KEY })
}

/** `reference` stays the same for one form, so a second press buys nothing twice. */
export const useBuyMakerStock = () =>
  useMutation<
    { stock_order: MakerStockOrder },
    FetchError,
    { item_id: string; quantity: number; reference: string; to: StockAddress }
  >({
    mutationFn: async (body) => await sdk.client.fetch("/partners/maker-stock-orders", { method: "POST", body }),
    onSettled: refresh,
  })

export const useCancelMakerStock = () =>
  useMutation<{ stock_order: MakerStockOrder & { canceled?: boolean; reason?: string | null } }, FetchError, string>({
    mutationFn: async (id) => await sdk.client.fetch(`/partners/maker-stock-orders/${id}/cancel`, { method: "POST" }),
    onSettled: refresh,
  })
