import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { queryKeysFactory } from "../../lib/query-key-factory"

/**
 * JYT materials for producers (#2990): JYT's own fabric attached to a
 * producer's design. A line on the producer's bill (cost, 10% fee, GST apart),
 * a hold on the stock, and JYT stock standing at makers' warehouses.
 */
export const jytMaterialQueryKeys = queryKeysFactory("jyt-materials" as const)

export type AdminJytMaterialLine = {
  id: string
  design_id: string
  design_name: string | null
  bill_id: string | null
  producer_partner_id: string
  producer_name: string | null
  maker: { id: string; name: string | null } | null
  inventory_item_id: string
  title: string | null
  unit: string | null
  status: "claiming" | "awaiting_payment" | "active" | "lapsed" | "cancelled" | "closed"
  terms: "prepaid" | "on_account"
  quantity: number
  accepted_quantity: number | null
  consumed_quantity: number | null
  held_quantity: number
  unit_cost: number
  cost_amount: number
  fee_amount: number
  gst_amount: number
  amount: number
  freight_amount: number | null
  freight_actual_amount: number | null
  freight_absorbed_by_jyt: number | null
  where: "at_jyt" | "on_the_way" | "at_maker"
  received_at: string | null
  shortfall_quantity: number | null
  shortfall_status: "open" | "resolved" | null
  leftover_quantity: number | null
  leftover_earmark_id: string | null
  replaces_line_id: string | null
  leftover_review: { run_id: string; reason: string; at: string } | null
  cancel_review: { why: string; reason: string; settle_reason?: string | null; at: string } | null
  /** Cancelled work settled to the cut metres: what was cut, what is paid, what went back. */
  cut_settlement: {
    cut_quantity: number
    released_quantity: number
    old_amount: number
    new_amount: number
    credit: number
    payment_case: "unpaid" | "paid" | "on_account"
    source: "logged" | "admin"
    at: string | null
  } | null
  quality_failure: { failed_quantity: number; remedy: "replace" | "credit"; credit: number; notes: string; at: string } | null
  needs_look: "leftover" | "cancel" | "shortfall" | null
  expires_at: string | null
  created_at: string
}

export type AdminMaterialEarmark = {
  id: string
  inventory_item_id: string
  item_title: string | null
  location_id: string
  holder_partner_id: string | null
  holder_name: string | null
  held_for_partner_id: string | null
  held_for_name: string | null
  held_for_design_id: string | null
  held_for_design_name: string | null
  quantity: number
  unit_cost: number | null
  status: "active" | "released"
  note: string | null
  created_at: string
}

export const useJytMaterialLines = (params?: { status?: string; needs_look?: boolean }) => {
  const { data, ...rest } = useQuery<{ materials: AdminJytMaterialLine[]; count: number }, FetchError>({
    queryKey: jytMaterialQueryKeys.list({ lines: true, ...params }),
    queryFn: () =>
      sdk.client.fetch(`/admin/purchase-bill-materials`, {
        method: "GET",
        query: { limit: 200, ...(params?.status ? { status: params.status } : {}), ...(params?.needs_look ? { needs_look: "true" } : {}) },
      }),
  })
  return { ...rest, materials: data?.materials ?? [], count: data?.count ?? 0 }
}

export const useMaterialEarmarks = (params?: { status?: string }) => {
  const { data, ...rest } = useQuery<{ earmarks: AdminMaterialEarmark[]; count: number }, FetchError>({
    queryKey: jytMaterialQueryKeys.list({ earmarks: true, ...params }),
    queryFn: () =>
      sdk.client.fetch(`/admin/material-earmarks`, {
        method: "GET",
        query: { limit: 200, ...(params?.status ? { status: params.status } : {}) },
      }),
  })
  return { ...rest, earmarks: data?.earmarks ?? [], count: data?.count ?? 0 }
}

const useInvalidate = () => {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: jytMaterialQueryKeys.all })
}

export type QualityFailurePayload = {
  failed_quantity: number
  remedy: "replace" | "credit"
  notes: string
  preview?: boolean
}

export type QualityFailureResult = {
  preview: boolean
  line_id: string
  bill_id: string
  remedy: "replace" | "credit"
  failed_quantity: number
  credit: number
  replacement_quantity: number
  replacement_location_id: string | null
  replacement_line_id: string | null
}

/** Bad fabric found after the maker's count: one free replacement, or a credit. `preview` writes nothing. */
export const useMaterialQualityFailure = (lineId: string) => {
  const invalidate = useInvalidate()
  return useMutation<QualityFailureResult, FetchError, QualityFailurePayload>({
    mutationFn: (body) => sdk.client.fetch(`/admin/purchase-bill-materials/${lineId}/quality-failure`, { method: "POST", body }),
    onSuccess: (out) => {
      if (!out.preview) invalidate()
    },
  })
}

export type LeftoverResult = {
  run_id: string
  status: string
  lines: Array<{ line_id: string; action: "close" | "wait" | "flag"; reason: string | null; leftover_quantity: number | null; earmark_id: string | null }>
}

/** A finished run's unused JYT fabric goes back to JYT (no credit to the producer). `preview` writes nothing. */
export const useCloseMaterialLeftover = () => {
  const invalidate = useInvalidate()
  return useMutation<LeftoverResult, FetchError, { run_id: string; preview?: boolean; admin_confirmed?: boolean }>({
    mutationFn: (body) => sdk.client.fetch(`/admin/purchase-bill-materials/leftover`, { method: "POST", body }),
    onSuccess: (_out, vars) => {
      if (!vars.preview) invalidate()
    },
  })
}

export type SettleCutResult = {
  preview: boolean
  already_settled: boolean
  line_id: string
  bill_id: string
  payment_case: "unpaid" | "paid" | "on_account"
  source: "logged" | "admin"
  cut_quantity: number
  logged_cut_quantity: number
  unlogged_cut_quantity: number
  released_quantity: number
  returned_quantity: number
  old_amount: number
  new_amount: number
  credit: number
  freight_amount: number
  stock_before: number | null
  stock_after: number | null
  pending_logs: number
  released_earmark_id: string | null
  pay_link_replaced?: boolean
}

/**
 * Cancelled work with part-cut fabric: the producer pays for the cut metres
 * only, the rest goes back to JYT. `preview` writes nothing.
 */
export const useSettleCutFabric = (lineId: string) => {
  const invalidate = useInvalidate()
  return useMutation<SettleCutResult, FetchError, { cut_quantity?: number; notes?: string; preview?: boolean }>({
    mutationFn: (body) => sdk.client.fetch(`/admin/purchase-bill-materials/${lineId}/settle-cut`, { method: "POST", body }),
    onSuccess: (out) => {
      if (!out.preview) invalidate()
    },
  })
}

export type FreightResult = {
  freight_actual_amount: number
  freight_amount: number
  freight_absorbed_by_jyt: number
  bill_total: number
}

export const useSetMaterialFreight = (lineId: string) => {
  const invalidate = useInvalidate()
  return useMutation<FreightResult, FetchError, { amount: number; notes?: string }>({
    mutationFn: (body) => sdk.client.fetch(`/admin/purchase-bill-materials/${lineId}/freight`, { method: "POST", body }),
    onSuccess: () => invalidate(),
  })
}

export const useResolveMaterialShortfall = (lineId: string) => {
  const invalidate = useInvalidate()
  return useMutation<{ id: string }, FetchError, { notes: string }>({
    mutationFn: (body) => sdk.client.fetch(`/admin/purchase-bill-materials/${lineId}/resolve-shortfall`, { method: "POST", body }),
    onSuccess: () => invalidate(),
  })
}

export const useReleaseMaterialEarmark = () => {
  const invalidate = useInvalidate()
  return useMutation<{ earmark: AdminMaterialEarmark }, FetchError, string>({
    mutationFn: (id) => sdk.client.fetch(`/admin/material-earmarks/${id}/release`, { method: "POST" }),
    onSuccess: () => invalidate(),
  })
}

export type AdminMaterialAsk = {
  id: string
  partner_id: string
  partner_name: string | null
  design_id: string | null
  design_name: string | null
  fabric: string
  quantity: number
  unit: string
  needed_by: string | null
  note: string | null
  status: "open" | "answered" | "closed"
  answer: string | null
  created_at: string
}

/** Fabric producers asked us for. */
export const useMaterialAsks = (params: { status?: string; limit: number; offset: number }) => {
  const { data, ...rest } = useQuery<{ asks: AdminMaterialAsk[]; count: number }, FetchError>({
    queryKey: jytMaterialQueryKeys.list({ asks: true, ...params }),
    queryFn: () => sdk.client.fetch(`/admin/purchase-bill-materials/asks`, { method: "GET", query: params }),
  })
  return { ...rest, asks: data?.asks ?? [], count: data?.count ?? 0 }
}

export const useUpdateMaterialAsk = (id: string) => {
  const invalidate = useInvalidate()
  return useMutation<{ ask: AdminMaterialAsk }, FetchError, { answer?: string; close?: boolean }>({
    mutationFn: (body) => sdk.client.fetch(`/admin/purchase-bill-materials/asks/${id}`, { method: "POST", body }),
    onSuccess: () => invalidate(),
  })
}

/** A fabric a maker offers from their own stock. The producer sees it only once it is verified. */
export type AdminMakerFabric = {
  id: string
  name: string
  price_per_metre: number
  metres_per_piece: number
  metres_available: number
  metres_needed: number
  pieces: number
  photo_urls: string[]
  status: "pending" | "verified" | "rejected" | "withdrawn"
  reason: string | null
  maker: { id: string; name: string | null }
  producer: { id: string | null; name: string | null }
  design: { id: string | null; name: string | null }
  request_id: string
  purpose: "sample" | "production"
  instead_of: string | null
  decided_at: string | null
  created_at: string
}

export const useMakerFabrics = (params: { status?: string; limit: number; offset: number }) => {
  const { data, ...rest } = useQuery<{ fabric_offers: AdminMakerFabric[]; count: number }, FetchError>({
    queryKey: jytMaterialQueryKeys.list({ makerFabrics: true, ...params }),
    queryFn: () => sdk.client.fetch(`/admin/maker-fabrics`, { method: "GET", query: params }),
  })
  return { ...rest, offers: data?.fabric_offers ?? [], count: data?.count ?? 0 }
}

export const useDecideMakerFabric = (id: string) => {
  const invalidate = useInvalidate()
  return useMutation<{ fabric_offer: AdminMakerFabric }, FetchError, { decision: "verify" | "reject"; reason?: string }>({
    mutationFn: (body) => sdk.client.fetch(`/admin/maker-fabrics/${id}/decision`, { method: "POST", body }),
    onSettled: () => invalidate(),
  })
}
