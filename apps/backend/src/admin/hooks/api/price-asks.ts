import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { enquiryQueryKeys } from "./quote-enquiries"
import { quoteQueryKeys } from "./quotes"

/** The price a buyer asked JYT for (#2984). Staff only: no partner may learn of it. */
const priceAskQueryKeys = queryKeysFactory("price_asks" as const)

export type AskBasis = "piece" | "total"

export type PriceAsk = {
  id: string
  amount: number
  basis: AskBasis
  currency_code: string
  note: string | null
  /** An earlier ask exists and this one came without its token: maybe someone else with the link. */
  unproven: boolean
  status: "open" | "replaced" | "revised" | "declined"
  /** On a quote, or sent along with the buying request. */
  from: "quote" | "request"
  created_at: string
  reply_note: string | null
  revised_quote_id: string | null
  answered_at: string | null
  shop_asked_at: string | null
  shop_asked: { amount: number; basis: AskBasis } | null
  quote: {
    id: string
    partner_id: string | null
    shop_name: string | null
    status: string
    accepted: boolean
    currency_code: string
    pieces: number
    per_piece: number | null
    total: number | null
    lines: { variant_id: string; title: string; quantity: number; unit_amount: number | null }[]
  } | null
  /** `difference` > 0: they want to pay less than quoted. */
  gap: { quoted: number; asked: number; difference: number; percent: number } | null
}

export type AskShopAnswer = {
  message: { to: string; text: { title: string; body: string }; same_as_buyer: boolean; sent: boolean; delivery?: { emails: number } }
}
export type RevisionAnswer = {
  revision: { currency_code: string; goods_before: number; goods_after: number; sent: boolean; quote_id?: string; buyer_url?: string | null; email?: { sent?: boolean } }
}

export const usePriceAsks = (about: { quote_id?: string; enquiry_id?: string }) =>
  useQuery({
    queryKey: priceAskQueryKeys.list(about),
    queryFn: () => sdk.client.fetch<{ price_asks: PriceAsk[]; count: number }>("/admin/price-asks", { query: { ...about, limit: 100 } }),
    enabled: !!(about.quote_id || about.enquiry_id),
  })

const useAskAction = <Body extends object, Answer>(id: string, action: string) => {
  const qc = useQueryClient()
  return useMutation<Answer, FetchError, Body & { preview?: boolean }>({
    mutationFn: (body) => sdk.client.fetch<Answer>(`/admin/price-asks/${id}/${action}`, { method: "POST", body }),
    onSuccess: async (_answer, body) => {
      if (body.preview) return
      await Promise.all(
        [priceAskQueryKeys.all, quoteQueryKeys.all, enquiryQueryKeys.all].map((queryKey) => qc.invalidateQueries({ queryKey }))
      )
    },
  })
}

export const useRevisePriceAsk = (id: string) =>
  useAskAction<{ lines: { variant_id: string; unit_amount: number }[]; note?: string | null }, RevisionAnswer>(id, "revise")

export const useAskShop = (id: string) =>
  useAskAction<{ amount?: number | null; basis?: AskBasis; same_as_buyer_ok?: boolean }, AskShopAnswer>(id, "ask-shop")

export const useAnswerPriceAsk = (id: string) =>
  useAskAction<{ outcome: "revised" | "declined"; note?: string | null }, { price_ask: PriceAsk; emailed: boolean }>(id, "answer")
