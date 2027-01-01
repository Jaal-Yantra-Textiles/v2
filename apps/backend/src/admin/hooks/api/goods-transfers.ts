import type { StaffCourierBooking } from "../../components/courier-bookings/courier-booking-panel"
import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { productionRunQueryKeys } from "./production-runs"

/**
 * Goods transfers on a production run (#891), for the ADMIN dashboard.
 *
 * The routes have existed since #891 S1; only partner-ui ever grew a surface
 * for them, so every admin transfer to date — including the live
 * Suryaloom → Dharamshala hop — was booked by hand against the API. That is
 * fine for a verification run and no way to operate: a hop the carrier
 * cancelled cannot be corrected by someone who cannot see it.
 */

const GOODS_TRANSFERS_QUERY_KEY = "goods-transfers" as const
export const goodsTransferQueryKeys = queryKeysFactory(GOODS_TRANSFERS_QUERY_KEY)

export type GoodsTransferStatus = "draft" | "in_transit" | "delivered" | "cancelled"

export type AdminGoodsTransfer = {
  id: string
  /**
   * 🔴 Nullable since #2144. A transfer is EITHER a production run's finished
   * output (this is set) or MATERIAL we already own moving between locations
   * (`inventory_item_id` is set instead). Typing this as a plain string told
   * every reader a material row could not exist, which is how a screen renders
   * `undefined` into a run link.
   */
  production_run_id: string | null
  /** The material being moved, on a material transfer. Null on run output. */
  inventory_item_id?: string | null
  design_id: string | null
  quantity: number
  from_location_id: string
  to_location_id: string | null
  /** The customer leg: the order whose shipping address the goods went to. */
  to_order_id?: string | null
  reason: "finishing" | "qc" | "packaging" | "stock" | "customer" | "other"
  status: GoodsTransferStatus
  shipment_id: string | null
  /**
   * Whether a carrier was booked for this hop — and whether we can still see it
   * (#1553). `waiting_confirm` has no waybill yet; `unresolved` means `shipment_id` names a
   * shipment the server could not read, which must never render as "no carrier
   * booked" — that is how someone re-books goods already collected.
   */
  carrier_state?: "not_booked" | "waiting_confirm" | "booked" | "unresolved"
  /** An India Post parcel through JYT; staff confirm or cancel it. */
  courier_booking?: StaffCourierBooking | null
  /** The waybill facts, when there is a shipment. */
  shipment?: {
    shipment_id: string
    carrier: string | null
    awb: string | null
    tracking_number: string | null
    tracking_url: string | null
    label_url: string | null
    status: string | null
    pickup_location_name: string | null
    pickup_scheduled_date: string | null
  } | null
  shipped_at: string | null
  received_at: string | null
  received_quantity: number | null
  /**
   * When the inventory movement was POSTED (#891, 2026-09-13) — distinct from
   * `received_at` on purpose.
   *
   * 🔴 `received_at` set with this null is a real operational state, not a
   * rounding error: the goods are physically at the destination and still on
   * the PARTNER's books, because the run behind them has not been approved.
   * Approval posts it. A screen that shows only `received_at` will say a
   * transfer is done while our stock says otherwise.
   */
  inventory_posted_at: string | null
  notes: string | null
  /** Carries `replaces_transfer_id` / `replaced_by_transfer_id` and the cancellation record. */
  metadata: Record<string, any> | null
  created_at: string
  updated_at: string
}

export type AdminGoodsTransfersResponse = {
  goods_transfers: AdminGoodsTransfer[]
}

export type AdminCreateGoodsTransferPayload = {
  /** Omit to use the run's own "send to" destination. */
  to_location_id?: string
  from_location_id?: string
  reason?: AdminGoodsTransfer["reason"]
  quantity?: number
  /** Omit for a self-driven hop — a real movement with no AWB. */
  carrier?: string
  weight_grams?: number
  dimensions_cm?: {
    length?: number
    width?: number
    breadth?: number
    height?: number
  }
  preferred_courier_id?: string | number
  notes?: string
  /** The cancelled hop this one re-books. Must be cancelled, and on this run. */
  replaces_transfer_id?: string
}

export type AdminCancelGoodsTransferPayload = {
  /**
   * "The carrier has already cancelled this waybill." Required for a booked
   * transfer — the route does not call the carrier, it records that someone
   * did.
   */
  carrier_cancelled?: boolean
  reason?: string
}

/**
 * What the receipt actually did. `moved: false` is a normal outcome, not a
 * failure — a customer leg or a same-location hop has no inventory movement to
 * make, and the reason says which.
 */
export type AdminGoodsTransferReceipt = {
  transfer_id: string
  status: "delivered"
  received_quantity: number
  moved: boolean
  skip_reason?: "customer_leg" | "same_location" | "zero_quantity"
  inventory_item_id?: string
  from_location_id?: string
  to_location_id?: string
  reservations_repointed: number
  shortfall: number
}

export const useGoodsTransfers = (
  productionRunId: string,
  options?: Omit<
    UseQueryOptions<
      AdminGoodsTransfersResponse,
      FetchError,
      AdminGoodsTransfersResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: goodsTransferQueryKeys.list(productionRunId),
    queryFn: async () =>
      sdk.client.fetch<AdminGoodsTransfersResponse>(
        `/admin/production-runs/${productionRunId}/transfers`,
        { method: "GET" }
      ),
    ...options,
  })

  return { ...data, ...rest }
}

/**
 * Everything that changes a transfer invalidates the run's DETAIL too, not just
 * the transfer list: the run page reads its goods location from a delivered
 * transfer, and the activity timeline gains a row on every one of these calls.
 */
const invalidate = (queryClient: any, productionRunId: string) => {
  queryClient.invalidateQueries({
    queryKey: goodsTransferQueryKeys.list(productionRunId),
  })
  queryClient.invalidateQueries({
    queryKey: productionRunQueryKeys.detail(productionRunId),
  })
}

export const useCreateGoodsTransfer = (
  productionRunId: string,
  options?: UseMutationOptions<
    { goods_transfer: any },
    FetchError,
    AdminCreateGoodsTransferPayload
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (payload: AdminCreateGoodsTransferPayload) =>
      sdk.client.fetch<{ goods_transfer: any }>(
        `/admin/production-runs/${productionRunId}/transfers`,
        { method: "POST", body: payload }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      invalidate(queryClient, productionRunId)
      options?.onSuccess?.(data, variables, _mutateResult, context)
    },
  })
}

/**
 * Cancel a BOOKED hop, recording that the carrier already cancelled it.
 * A draft is cancelled by `useDeleteGoodsTransfer` below — same outcome, but
 * the two are separate calls because only one of them is an assertion about
 * something that happened outside this system.
 */
export const useCancelGoodsTransfer = (
  productionRunId: string,
  options?: UseMutationOptions<
    { goods_transfer: AdminGoodsTransfer },
    FetchError,
    { transferId: string } & AdminCancelGoodsTransferPayload
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ transferId, ...body }) =>
      sdk.client.fetch<{ goods_transfer: AdminGoodsTransfer }>(
        `/admin/production-runs/${productionRunId}/transfers/${transferId}/cancel`,
        { method: "POST", body }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      invalidate(queryClient, productionRunId)
      options?.onSuccess?.(data, variables, _mutateResult, context)
    },
  })
}

/**
 * Receive a hop (#891 S3) — the call that actually moves the inventory.
 *
 * Deliberately separate from the carrier's "delivered" scan: the scan says a
 * box arrived, this says a person opened it and counted what was inside.
 * Omitting `received_quantity` means "all of it", which is the common case.
 */
export const useReceiveGoodsTransfer = (
  productionRunId: string,
  options?: UseMutationOptions<
    { goods_transfer: AdminGoodsTransfer; receipt: AdminGoodsTransferReceipt },
    FetchError,
    { transferId: string; received_quantity?: number; notes?: string }
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ transferId, ...body }) =>
      sdk.client.fetch<{
        goods_transfer: AdminGoodsTransfer
        receipt: AdminGoodsTransferReceipt
      }>(
        `/admin/production-runs/${productionRunId}/transfers/${transferId}/receive`,
        { method: "POST", body }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      invalidate(queryClient, productionRunId)
      options?.onSuccess?.(data, variables, _mutateResult, context)
    },
  })
}

export const useDeleteGoodsTransfer = (
  productionRunId: string,
  options?: UseMutationOptions<
    { goods_transfer: AdminGoodsTransfer },
    FetchError,
    string
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (transferId: string) =>
      sdk.client.fetch<{ goods_transfer: AdminGoodsTransfer }>(
        `/admin/production-runs/${productionRunId}/transfers/${transferId}`,
        { method: "DELETE" }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      invalidate(queryClient, productionRunId)
      options?.onSuccess?.(data, variables, _mutateResult, context)
    },
  })
}
