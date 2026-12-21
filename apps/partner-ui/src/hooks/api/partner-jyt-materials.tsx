import { FetchError } from "@medusajs/js-sdk"
import { UseMutationOptions, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * #2990 — JYT's own material for a producer's design.
 *
 * JYT is one more supplier in "Buy materials", but its material is not bought
 * as a purchase: it is ATTACHED to one of your designs. That sets the stock
 * aside, adds the design's material line and puts a line on your bill (cost,
 * JYT's fee and GST shown apart). The price is fixed when you attach.
 */
export const jytMaterialsQueryKeys = queryKeysFactory("partner-jyt-materials" as const)

export type JytMaterial = {
  id: string
  title: string
  sku: string | null
  thumbnail: string | null
  photos: string[]
  unit: string | null
  color: string | null
  composition: string | null
  width: string | null
  /** JYT's unit cost, before the fee and GST. */
  unit_price: number
  currency_code: string
  supplier: { id: string; name: string; logo: string | null; place: string | null }
  jyt: {
    source: "jyt_location" | "earmark"
    location_id: string | null
    earmark_id: string | null
    /** Already at a maker's warehouse, held for you. */
    at_maker: boolean
    available_quantity: number
    /**
     * The smallest attach allowed now: 3 m for material sold by the metre, or
     * the whole remainder when less than that is left. null = no minimum.
     * Optional: older servers do not send it.
     */
    minimum_quantity?: number | null
    fee_bps: number
    gst_bps: number
  }
}

export type JytMaterialsResponse = {
  materials: JytMaterial[]
  count: number
  available: boolean
  reason: string | null
  fee_bps: number
  gst_bps: number
  hold_days: number
  /** `unlimited`: JYT chose no limit for you. `limit: null` without it = not set yet. */
  on_account: { enabled: true; unlimited?: boolean; limit: number | null; outstanding: number } | null
}

export type JytMaterialLine = {
  id: string
  design_id: string
  bill_id: string | null
  title: string | null
  unit: string | null
  status: "awaiting_payment" | "active" | "lapsed" | "cancelled"
  terms: "prepaid" | "on_account"
  quantity: number
  accepted_quantity: number | null
  unit_cost: number
  cost_amount: number
  fee_amount: number
  gst_amount: number
  freight_amount: number | null
  amount: number
  expires_at: string | null
  where: "at_jyt" | "on_the_way" | "at_maker"
  maker: { id: string; name: string | null } | null
  pay_link?: string | null
}

export const useJytMaterials = (options?: { enabled?: boolean }) => {
  const { data, ...rest } = useQuery({
    queryKey: jytMaterialsQueryKeys.list({ offers: true }),
    queryFn: async () => sdk.client.fetch<JytMaterialsResponse>(`/partners/purchases/jyt-materials`, { method: "GET" }),
    ...options,
  })
  return { ...rest, data, materials: data?.materials ?? [] }
}

export type AttachJytMaterialPayload = {
  design_id: string
  inventory_item_id: string
  quantity: number
  location_id?: string
  earmark_id?: string
}

export const useAttachJytMaterial = (
  options?: UseMutationOptions<{ material: JytMaterialLine | null; materials: JytMaterialLine[] }, FetchError, AttachJytMaterialPayload>
) =>
  useMutation({
    mutationFn: async ({ design_id, ...body }) =>
      sdk.client.fetch<{ material: JytMaterialLine | null; materials: JytMaterialLine[] }>(
        `/partners/designs/${design_id}/jyt-materials`,
        { method: "POST", body }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: jytMaterialsQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
    ...options,
  })

/**
 * What the attach will cost, worked out the way the server does (the server's
 * figure is the one billed): cost, fee on the cost, GST on both.
 */
export const previewJytPrice = (unitCost: number, quantity: number, feeBps: number, gstBps: number) => {
  const r2 = (v: number) => Math.round(v * 100) / 100
  const cost = r2(unitCost * quantity)
  const fee = r2((cost * feeBps) / 10000)
  const gst = r2(((cost + fee) * gstBps) / 10000)
  return { cost, fee, gst, total: Math.round(cost + fee + gst) }
}
