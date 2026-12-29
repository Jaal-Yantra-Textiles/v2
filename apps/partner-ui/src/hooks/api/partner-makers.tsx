import { useQuery } from "@tanstack/react-query"
import qs from "qs"

import { sdk } from "../../lib/client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/** #2753 S2b — a producer finds a maker. Producer plan only; opt-in makers only. */
export const partnerMakersQueryKeys = queryKeysFactory("partner-makers" as const)

export type MakerRate = {
  id: string
  technique: string
  unit: string
  min_qty: number | null
  max_qty: number | null
  currency_code: string
  price_low: number
  price_high: number | null
  setup_fee: number | null
  lead_days: number | null
  fits_quantity: boolean
  observed_at: string
}

export type MakerMatch = {
  partner: { id: string; name: string; handle?: string; country_code: string | null }
  evidence: { id: string; title: string; technique: string | null; material: string | null; media: { id: string; url: string }[] }[]
  rates: MakerRate[]
  needs_rate: boolean
}

export type MakerSearchParams = {
  technique?: string
  material?: string
  product_type?: string
  q?: string
  quantity?: number
}

export const useSearchMakers = (params: MakerSearchParams, enabled = true) => {
  const hasFilter = !!(params.technique || params.material || params.product_type || params.q)
  const { data, ...rest } = useQuery({
    queryKey: partnerMakersQueryKeys.list(params),
    enabled: enabled && hasFilter,
    queryFn: async () =>
      await sdk.client.fetch<{ producer: boolean; makers: MakerMatch[] }>(
        `/partners/makers?${qs.stringify(params, { skipNulls: true })}`,
        { method: "GET" }
      ),
  })
  return { producer: data?.producer, makers: data?.makers ?? [], hasFilter, ...rest }
}

export type MakerProfile = {
  maker: { id: string; name: string; handle?: string; country_code: string | null }
  rates: Omit<MakerRate, "fits_quantity">[]
  samples: { id: string; title: string; technique: string | null; material: string | null; media: { id: string; url: string }[] }[]
}

/** One maker's work and prices. 404 when they are not open to outside work. */
export const usePartnerMaker = (makerId: string) =>
  useQuery({
    queryKey: partnerMakersQueryKeys.detail(makerId),
    enabled: !!makerId,
    retry: false,
    queryFn: () => sdk.client.fetch<MakerProfile>(`/partners/makers/${makerId}`, { method: "GET" }),
  })
