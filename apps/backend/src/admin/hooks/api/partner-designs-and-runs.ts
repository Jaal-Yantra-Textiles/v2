import { FetchError } from "@medusajs/js-sdk"
import { QueryKey, useQuery, UseQueryOptions } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { queryKeysFactory } from "../../lib/query-key-factory"

export type PartnerRunState =
  | "not_sent"
  | "sent"
  | "in_progress"
  | "finished_not_completed"
  | "completed"
  | "cancelled"

export interface PartnerRunRow {
  id: string
  state: PartnerRunState
  status: string | null
  run_type: string | null
  role: string | null
  quantity: number
  produced_quantity: number | null
  rejected_quantity: number | null
  price: number | null
  price_basis: string | null
  output: Array<{ size_label?: string; color?: string; quantity: number }> | null
  created_at: string | null
  started_at: string | null
  finished_at: string | null
  completed_at: string | null
}

export interface PartnerDesignGroup {
  design_id: string | null
  name: string | null
  status: string | null
  product_type: string | null
  thumbnail_url: string | null
  linked: boolean
  stage_role: string | null
  latest_at: string | null
  totals: {
    runs: number
    ordered: number
    made: number
    open_runs: number
    open_pieces: number
    finished_not_completed: number
    no_price: number
  }
  runs: PartnerRunRow[]
}

export interface PartnerDesignsAndRuns {
  partner: { id: string; name: string | null }
  designs: PartnerDesignGroup[]
  totals: {
    designs: number
    designs_with_runs: number
    runs: number
    ordered: number
    made: number
    open_runs: number
    open_pieces: number
    finished_not_completed: number
    no_price: number
  }
}

const keys = queryKeysFactory("partner-designs-and-runs")

/** One partner's designs and runs grouped by design (#2775). Off until picked. */
export const usePartnerDesignsAndRuns = (
  partnerId: string | null | undefined,
  options?: Omit<
    UseQueryOptions<PartnerDesignsAndRuns, FetchError, PartnerDesignsAndRuns, QueryKey>,
    "queryFn" | "queryKey"
  >
) =>
  useQuery({
    queryFn: async () =>
      sdk.client.fetch<PartnerDesignsAndRuns>(
        `/admin/partners/${partnerId}/designs-and-runs`,
        { method: "GET" }
      ) as Promise<PartnerDesignsAndRuns>,
    queryKey: keys.detail(String(partnerId)),
    enabled: !!partnerId,
    ...options,
  })
