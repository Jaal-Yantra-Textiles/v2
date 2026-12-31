import { FetchError } from "@medusajs/js-sdk"
import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import type { JytPack } from "../../lib/jyt-pack"
import { finishedPriceQueryKeys } from "./partner-jyt-materials"

/** GET /partners/designs/:id/cost-plan — what ONE piece costs. The owner's only. */
export type CostPlanFabric = {
  inventory_item_id: string
  name: string
  photo: string | null
  unit: string | null
  made_by: string | null
  per_piece: number | null
  needed: number | null
  bought: { quantity: number; amount: number } | null
  left_over: number
  offer: {
    from: "jyt" | "jyt_ask" | "partner" | "own"
    seller: string | null
    unit_price: number
    currency_code: string
    available: number | null
    pack: JytPack | null
    location_id: string | null
    earmark_id: string | null
  } | null
  buy: { quantity: number; amount: number; packs: number; minimum: boolean; in_stock: boolean; action: "take" | "ask" | null } | null
  whole_packs: {
    packs: number
    quantity: number
    amount: number
    per_piece: number | null
    left_over: number
    in_stock: boolean
    saves: number
  } | null
  problem: "metres" | "price" | null
  amount: number | null
  amount_per_piece: number | null
  currency_code: string | null
  counted: boolean
  instead: { per_piece: number | null; total: number; complete: boolean } | null
}

export type CostPlanMaker = {
  response_id: string
  request_id: string
  maker: { id: string; name: string | null }
  kind: "accepted" | "firm" | "estimate"
  counted: boolean
  unit_price: number
  setup_fee: number
  currency_code: string
  for_quantity: number | null
  lead_time_days: number | null
  firm_until: string | null
  amount: number | null
}

export type CostPlan = {
  pieces: number | null
  fabrics: CostPlanFabric[]
  work: { technique: string; makers: CostPlanMaker[] }[]
  own_work: { per_piece: number; currency_code: string } | null
  setup_fees: number
  setup_per_piece: number | null
  total: number | null
  per_piece: number | null
  currency_code: string | null
  complete: boolean
  missing: { what: "pieces" | "fabric" | "fabric_choice" | "metres" | "price" | "maker" | "currency"; name?: string }[]
}

/** Under the finished price's key: whatever moves that (fabric, a maker's price) moves this. */
export const useDesignCostPlan = (designId: string, input: { pieces: number | null; makers: string[] }, enabled = true) => {
  const query = {
    ...(input.pieces ? { pieces: input.pieces } : {}),
    ...(input.makers.length ? { makers: input.makers.join(",") } : {}),
  }
  const { data, ...rest } = useQuery<{ cost_plan: CostPlan }, FetchError>({
    queryKey: [...finishedPriceQueryKeys.all, "cost-plan", designId, query],
    enabled: enabled && !!designId,
    staleTime: 0,
    // Another number of pieces changes figures, never the shape of the card.
    placeholderData: keepPreviousData,
    queryFn: () => sdk.client.fetch(`/partners/designs/${designId}/cost-plan`, { method: "GET", query }),
  })
  return { plan: data?.cost_plan ?? null, ...rest }
}
