import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { redirectToPayU } from "./subscription"

/**
 * #3062 — the partner's prepaid balance with JYT. It pays for the courier when
 * a JYT maker ships one of the partner's orders on JYT's courier account.
 * Always asked of JYT itself, also when the shop is on a dedicated server.
 */
export type JytBalanceEntry = {
  id: string
  kind: "deposit" | "charge" | "refund" | "adjustment" | string
  amount: number
  reason: string | null
  maker_order_id: string | null
  source_ref: string | null
  created_at: string | null
}

export type JytBalance = {
  balance: { currency_code: string; balance: number; held: number; credit_limit: number; available: number }
  included_parcels: { used: number; per_month: number; max_kg: number }
  entries: JytBalanceEntry[]
  waiting: Array<{ reference_id: string; display_ref: string | null; needs: number; maker_paid_by: "partner" | "jyt" }>
  topup: { min: number; max: number; currency_code: string }
}

export const JYT_BALANCE_QUERY_KEY = ["jyt-balance"] as const

export const useJytBalance = () =>
  useQuery({
    queryKey: JYT_BALANCE_QUERY_KEY,
    queryFn: () => sdk.client.fetch<JytBalance>("/partners/jyt-balance", { method: "GET" }),
  })

/** Starts a PayU payment and sends the browser to PayU. The balance changes only once PayU confirms. */
export const useTopUpJytBalance = () =>
  useMutation({
    mutationFn: async (amount: number) => {
      const res = await sdk.client.fetch<{ payment_url: string; payment_data: Record<string, unknown> }>(
        "/partners/jyt-balance/topup",
        { method: "POST", body: { amount } }
      )
      redirectToPayU(res.payment_url, res.payment_data)
      return res
    },
  })
