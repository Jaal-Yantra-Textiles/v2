import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { FetchError } from "@medusajs/js-sdk"

import { sdk } from "../../lib/client"
import type { IndiaPostPickupOffer } from "../../lib/india-post-parcel"
import { queryKeysFactory } from "../../lib/query-key-factory"
import type { PortalParcel } from "../../lib/parcel-line"

/**
 * #891 — post-production goods movement for one of the partner's own runs.
 *
 * A run's output frequently has to travel before it can be sold: to a finishing
 * or QC partner, to a packaging warehouse, or into stock. These drive
 * `/partners/production-runs/:id/transfers`, which reuses the same carrier
 * machinery as every other shipment (DTDC, Delhivery and Shiprocket).
 *
 * The carrier is optional on purpose — a van run between two of our own
 * locations is a real movement, and refusing to record it would just push the
 * truth back out of the system.
 */

const GOODS_TRANSFERS_QUERY_KEY = "goods_transfers" as const
export const goodsTransfersQueryKeys = queryKeysFactory(
  GOODS_TRANSFERS_QUERY_KEY
)

export type GoodsTransfer = {
  id: string
  production_run_id: string
  design_id?: string | null
  quantity: number
  from_location_id: string
  to_location_id?: string | null
  /** Absent on older servers. */
  to_location_name?: string | null
  /** The customer leg: the order the goods went to (no location then). */
  to_order_id?: string | null
  reason: "finishing" | "qc" | "packaging" | "stock" | "customer" | "other"
  status: "draft" | "in_transit" | "delivered" | "cancelled"
  shipment_id?: string | null
  shipped_at?: string | null
  received_at?: string | null
  received_quantity?: number | null
  /** The parcel, when a courier takes it. It may still wait for JYT. */
  shipment?: {
    carrier: string | null
    label_url?: string | null
    awb: string | null
    tracking_url: string | null
  } | null
  /** The same parcel as every screen reads it. Null on a run no producer asked for. */
  parcel?: PortalParcel | null
  /** An India Post parcel through JYT. */
  courier_booking?: CourierBooking | null
  /** Set on a hop to the next maker, which the stage panel shows instead. */
  metadata?: Record<string, unknown> | null
  notes?: string | null
  created_at?: string
}

export type CourierBooking = {
  state: "waiting_confirm" | "confirmed" | "cancelled"
  pickup_date: string
  /** Rupees taken from this partner's JYT balance, once confirmed. */
  charged_to_you: number | null
}

export type GoodsTransfersResponse = {
  goods_transfers: GoodsTransfer[]
  /** How India Post can take a parcel through JYT; null when it can't. */
  india_post?: IndiaPostPickupOffer | null
}

export type CreateGoodsTransferPayload = {
  /** Omit when JYT set where the run's goods go: the backend uses that. */
  to_location_id?: string
  from_location_id?: string
  reason?: GoodsTransfer["reason"]
  quantity?: number
  /** Omit to record the hop without booking a carrier. */
  carrier?: string
  weight_grams?: number
  dimensions_cm?: {
    length?: number
    width?: number
    breadth?: number
    height?: number
  }
  preferred_courier_id?: string | number
  /** India Post only: the day the postman comes, YYYY-MM-DD. */
  pickup_date?: string
  notes?: string
}

export type CreateGoodsTransferResponse = {
  goods_transfer: {
    transfer_id: string
    status: string
    from_location_id: string
    to_location_id: string | null
    to_order_id?: string | null
    quantity: number
    carrier?: string
    awb?: string
    tracking_url?: string
    label_url?: string
    shipment_id?: string
    booking_stage?: string
  }
}

export const usePartnerGoodsTransfers = (
  runId: string,
  options?: Omit<
    UseQueryOptions<
      GoodsTransfersResponse,
      FetchError,
      GoodsTransfersResponse,
      QueryKey
    >,
    "queryKey" | "queryFn"
  >
) =>
  useQuery({
    queryFn: () =>
      sdk.client.fetch<GoodsTransfersResponse>(
        `/partners/production-runs/${runId}/transfers`,
        { method: "GET" }
      ),
    queryKey: goodsTransfersQueryKeys.list(runId),
    ...options,
    enabled: !!runId && options?.enabled !== false,
  })

export const useCreatePartnerGoodsTransfer = (
  runId: string,
  options?: UseMutationOptions<
    CreateGoodsTransferResponse,
    FetchError,
    CreateGoodsTransferPayload
  >
) => {
  const queryClient = useQueryClient()
  return useMutation({
    ...options,
    mutationFn: (payload: CreateGoodsTransferPayload) =>
      sdk.client.fetch<CreateGoodsTransferResponse>(
        `/partners/production-runs/${runId}/transfers`,
        // The SDK client serialises the body itself — pre-stringifying sends a
        // quoted string the route can't parse.
        { method: "POST", body: payload }
      ),
    onSuccess: (...args) => {
      queryClient.invalidateQueries({
        queryKey: goodsTransfersQueryKeys.list(runId),
      })
      options?.onSuccess?.(...args)
    },
  })
}


export type GoodsReceipt = {
  transfer_id: string
  run_id: string
  /** True when it was counted in before: nothing moved this time. */
  already_received: boolean
  received_quantity: number
  /** False while the run's stock waits for its approval. */
  moved: boolean
}

/** The producer counts in the maker's pieces. `runId` is the maker's run. */
export const useReceiveGoodsTransfer = (
  runId: string,
  options?: UseMutationOptions<
    { receipt: GoodsReceipt },
    FetchError,
    { transfer_id: string; received_quantity: number; notes?: string }
  >
) => {
  const queryClient = useQueryClient()
  const { onSuccess, ...rest } = options ?? {}
  return useMutation({
    ...rest,
    mutationFn: ({ transfer_id, ...body }) =>
      sdk.client.fetch<{ receipt: GoodsReceipt }>(
        `/partners/production-runs/${runId}/transfers/${transfer_id}/receive`,
        { method: "POST", body }
      ),
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: goodsTransfersQueryKeys.list(runId) })
      // Pieces short of what was sent become a transit loss on the job.
      queryClient.invalidateQueries({ queryKey: ["partner-transit-losses"] })
      onSuccess?.(...args)
    },
  })
}

/** Cancel a transfer no courier has been booked for (the maker or the producer). */
export const useCancelGoodsTransfer = (
  runId: string,
  options?: UseMutationOptions<{ goods_transfer: GoodsTransfer; message: string }, FetchError, string>
) => {
  const queryClient = useQueryClient()
  const { onSettled, ...rest } = options ?? {}
  return useMutation({
    ...rest,
    mutationFn: (transferId) =>
      sdk.client.fetch<{ goods_transfer: GoodsTransfer; message: string }>(
        `/partners/production-runs/${runId}/transfers/${transferId}`,
        { method: "DELETE" }
      ),
    // Also after a refusal: it was booked or received meanwhile, so show that.
    onSettled: (...args) => {
      queryClient.invalidateQueries({ queryKey: goodsTransfersQueryKeys.list(runId) })
      onSettled?.(...args)
    },
  })
}
