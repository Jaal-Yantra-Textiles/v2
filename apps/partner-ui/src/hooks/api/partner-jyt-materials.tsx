import { FetchError } from "@medusajs/js-sdk"
import { UseMutationOptions, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { type JytPack, unitCostFor } from "../../lib/jyt-pack"
import type { JytCutSettlement } from "../../lib/jyt-material-line"
import { inventoryItemsQueryKeys } from "./inventory"
import type { PortalParcel } from "../../lib/parcel-line"

/**
 * #2990 — JYT's own material for a producer's design.
 *
 * JYT is one more supplier in "Buy materials", but its material is not bought
 * as a purchase: it is ATTACHED to one of your designs. That sets the stock
 * aside, adds the design's material line and puts a line on your bill (cost,
 * JYT's fee and GST shown apart). The price is fixed when you attach.
 */
export const jytMaterialsQueryKeys = queryKeysFactory("partner-jyt-materials" as const)

/** Fabric and making as one price; read again whenever a design's fabric changes. */
export const finishedPriceQueryKeys = queryKeysFactory("partner-finished-design-price" as const)

const refreshLines = () => {
  queryClient.invalidateQueries({ queryKey: jytMaterialsQueryKeys.all })
  queryClient.invalidateQueries({ queryKey: finishedPriceQueryKeys.all })
  // Taking a fabric also puts it on the design's own material list.
  queryClient.invalidateQueries({ queryKey: ["partner-design-inventory"] })
  // A sample's price says whether its fabric is taken.
  queryClient.invalidateQueries({ queryKey: ["partner-estimate-requests"] })
}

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
    /** Whole packs cost less a metre. Absent on older servers. */
    pack?: JytPack | null
    fee_bps: number
    gst_bps: number
  }
}

/** A JYT fabric you cannot take now: none free, or no price yet. You can ask for it. */
export type JytAskMaterial = Pick<JytMaterial, "id" | "title" | "thumbnail" | "photos" | "unit" | "color" | "composition" | "width"> & {
  why: "no_stock" | "no_price"
}

export type JytMaterialsResponse = {
  materials: JytMaterial[]
  /** Absent on older servers, which take no questions. */
  ask?: JytAskMaterial[]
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
  status: "awaiting_payment" | "active" | "lapsed" | "cancelled" | "closed"
  /** Cut so far: once any is cut the line cannot be taken back. */
  held_quantity?: number
  leftover_quantity?: number | null
  replaces_line_id?: string | null
  terms: "prepaid" | "on_account"
  quantity: number
  accepted_quantity: number | null
  unit_cost: number
  cost_amount: number
  fee_amount: number
  gst_amount: number
  freight_amount: number | null
  /** 1 = all of it is theirs; null = the usual half. */
  freight_producer_share?: number | null
  amount: number
  expires_at: string | null
  /** The box on its way to the maker, when there is one. */
  parcel?: PortalParcel | null
  where: "at_jyt" | "on_the_way" | "at_maker"
  maker: { id: string; name: string | null } | null
  shortfall_quantity?: number | null
  pay_link?: string | null
  /** On one bill with the maker's work: paid there, not here. */
  paid_with_making?: boolean
  /** What `pay_link` asks for. */
  pay_amount?: number | null
  /** The work was cancelled after some fabric was cut: only the cut metres are paid for. */
  cut_settlement?: JytCutSettlement | null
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
  /** The total taken. */
  quantity: number
  /** What one piece needs, saved on the design. */
  per_piece_quantity?: number
  location_id?: string
  earmark_id?: string
  /** Sent as `prepaid` when a trusted account's attach does not fit on account. */
  terms?: "prepaid" | "on_account"
  /** For the sample one maker priced: the fabric goes on its bill. */
  sample_response_id?: string
  /** They read that the whole courier to the maker is theirs. */
  freight_terms_shown?: true
}

/** What the producer pays of the courier to the maker, in words. */
export type FreightTerms = { producer_share: number; text: string }

export const useAttachJytMaterial = (
  options?: UseMutationOptions<{ material: JytMaterialLine | null; materials: JytMaterialLine[] }, FetchError, AttachJytMaterialPayload>
) =>
  useMutation({
    ...options,
    mutationFn: async ({ design_id, ...body }) =>
      sdk.client.fetch<{ material: JytMaterialLine | null; materials: JytMaterialLine[] }>(
        `/partners/designs/${design_id}/jyt-materials`,
        { method: "POST", body }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      refreshLines()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })

/**
 * What the attach will cost, worked out the way the server does (the server's
 * figure is the one billed): cost, fee on the cost, GST on both.
 */
export const previewJytPrice = (
  listUnitCost: number,
  quantity: number,
  feeBps: number,
  gstBps: number,
  stock?: { pack?: JytPack | null; available: number }
) => {
  const { unit_cost: unitCost, packs } = unitCostFor(listUnitCost, quantity, stock?.pack, stock?.available)
  const r2 = (v: number) => Math.round(v * 100) / 100
  const cost = r2(unitCost * quantity)
  const fee = r2((cost * feeBps) / 10000)
  const gst = r2(((cost + fee) * gstBps) / 10000)
  return { cost, fee, gst, total: Math.round(cost + fee + gst), packs }
}

export { howJytAttachIsPaid, previewIncomingCount } from "../../lib/jyt-material-line"
export type { JytAttachPayment } from "../../lib/jyt-material-line"

// ───────────────────────── the producer's lines on a design ─────────────────────────

export const useWithdrawJytMaterial = (
  designId: string,
  options?: UseMutationOptions<{ withdrawn: { status: string; credited: number }; materials: JytMaterialLine[] }, FetchError, string>
) =>
  useMutation({
    ...options,
    mutationFn: async (lineId) =>
      sdk.client.fetch<{ withdrawn: { status: string; credited: number }; materials: JytMaterialLine[] }>(
        `/partners/designs/${designId}/jyt-materials/${lineId}`,
        { method: "DELETE" }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      refreshLines()
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })

export const useDesignJytMaterials = (designId: string, options?: { enabled?: boolean }) => {
  const { data, ...rest } = useQuery({
    queryKey: jytMaterialsQueryKeys.list({ design: designId }),
    queryFn: async () =>
      sdk.client.fetch<{ materials: JytMaterialLine[]; freight?: FreightTerms }>(`/partners/designs/${designId}/jyt-materials`, { method: "GET" }),
    ...options,
  })
  return { ...rest, materials: data?.materials ?? [], freight: data?.freight ?? null }
}

// ───────────────────────── the maker's side ─────────────────────────

/**
 * JYT fabric on its way to this maker's warehouse for a producer's design.
 * No prices on purpose: what the producer pays JYT is not the maker's business.
 */
export type IncomingJytMaterial = {
  id: string
  title: string | null
  unit: string | null
  inventory_item_id: string
  /** What JYT sent. */
  quantity: number
  design: { id: string; name: string | null }
  /** The box this fabric travels in. Absent on older servers. */
  parcel?: PortalParcel | null
  transfer_id: string
  received_at: string | null
  accepted_quantity: number | null
  created_at: string
}

export type IncomingJytMaterialsResponse = { incoming_materials: IncomingJytMaterial[]; count: number }

export const useIncomingJytMaterials = (params?: { all?: boolean }, options?: { enabled?: boolean }) => {
  const { data, ...rest } = useQuery({
    queryKey: jytMaterialsQueryKeys.list({ incoming: true, all: !!params?.all }),
    queryFn: async () =>
      sdk.client.fetch<IncomingJytMaterialsResponse>(
        `/partners/incoming-materials${params?.all ? "?all=true" : ""}`,
        { method: "GET" }
      ),
    ...options,
  })
  return { ...rest, incoming_materials: data?.incoming_materials ?? [], count: data?.count ?? 0 }
}

export type ReceiveIncomingJytMaterialPayload = {
  /** Everything that arrived, usable or not, in the material's own unit. */
  counted: number
  /** The part of it that cannot be used. */
  damaged?: number
  photos: string[]
  notes?: string
}

export type ReceiveIncomingJytMaterialResponse = {
  line_id: string
  accepted_quantity: number
  shortfall_quantity: number
  started_job_ids: string[]
}

export const useReceiveIncomingJytMaterial = (
  lineId: string,
  options?: UseMutationOptions<ReceiveIncomingJytMaterialResponse, FetchError, ReceiveIncomingJytMaterialPayload>
) =>
  useMutation({
    ...options,
    mutationFn: async (body) =>
      sdk.client.fetch<ReceiveIncomingJytMaterialResponse>(`/partners/incoming-materials/${lineId}/receive`, {
        method: "POST",
        body,
      }),
    onSuccess: (data, variables, onMutateResult, context) => {
      refreshLines()
      // The count is stock at the maker's warehouse: the inventory screen must re-read.
      queryClient.invalidateQueries({ queryKey: inventoryItemsQueryKeys.all })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })

/** Who gets the fabric. Set once: a change of maker is arranged by JYT. */
export const useSetJytMaterialMaker = (designId: string) =>
  useMutation<{ materials: JytMaterialLine[] }, FetchError, { line_id: string; maker_partner_id: string }>({
    mutationFn: async ({ line_id, maker_partner_id }) =>
      await sdk.client.fetch(`/partners/designs/${designId}/jyt-materials/${line_id}/maker`, {
        method: "POST",
        body: { maker_partner_id },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jytMaterialsQueryKeys.all }),
  })
