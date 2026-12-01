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
 * Material ON LOAN to a production run (#2719), for the run page.
 *
 * A loan is a material transfer that names the run: it is reserved for the run
 * once counted in, and when the run completes or is cancelled a DRAFT return
 * for the leftover is created automatically. Nothing on either leg moves stock
 * until somebody counts it in at the far end — which is what "Receive" does.
 */

const MATERIAL_LOANS_QUERY_KEY = "material-loans" as const
export const materialLoanQueryKeys = queryKeysFactory(MATERIAL_LOANS_QUERY_KEY)

export type MaterialTransferStatus = "draft" | "in_transit" | "delivered" | "cancelled"

export type AdminMaterialTransfer = {
  id: string
  inventory_item_id: string | null
  quantity: number
  from_location_id: string
  to_location_id: string | null
  status: MaterialTransferStatus
  received_at: string | null
  received_quantity: number | null
  notes: string | null
  for_production_run_id?: string | null
  return_to_origin?: boolean
  returns_transfer_id?: string | null
  created_at?: string
}

export type AdminMaterialLoan = AdminMaterialTransfer & {
  inventory_item: { id: string; title: string | null; sku: string | null } | null
  /** Null until the loan is counted in — nothing is at the far end yet. */
  balance: { received: number; used: number; left: number } | null
  /** The trip home, drafted when the run completed or was cancelled. */
  returns: AdminMaterialTransfer[]
}

export type AdminMaterialLoansResponse = {
  material_loans: AdminMaterialLoan[]
  /** The run partner's own warehouse — where a new loan most likely goes. */
  suggested_to_location_id: string | null
}

export type AdminLendMaterialPayload = {
  inventory_item_id: string
  from_location_id: string
  to_location_id: string
  quantity: number
  return_to_origin: boolean
  notes?: string
}

export type AdminMaterialReceipt = {
  transfer_id: string
  moved: boolean
  skip_reason?: string
  quantity: number
  shortfall: number
}

export const useMaterialLoans = (
  productionRunId: string,
  options?: Omit<
    UseQueryOptions<
      AdminMaterialLoansResponse,
      FetchError,
      AdminMaterialLoansResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: materialLoanQueryKeys.list(productionRunId),
    queryFn: async () =>
      sdk.client.fetch<AdminMaterialLoansResponse>(
        `/admin/production-runs/${productionRunId}/material-loans`,
        { method: "GET" }
      ),
    ...options,
  })

  return { ...data, ...rest }
}

/**
 * A loan or a receipt changes the run's reservations and its activity, so the
 * run DETAIL is invalidated along with the loan list.
 */
const invalidate = (queryClient: any, productionRunId: string) => {
  queryClient.invalidateQueries({ queryKey: materialLoanQueryKeys.list(productionRunId) })
  queryClient.invalidateQueries({ queryKey: productionRunQueryKeys.detail(productionRunId) })
}

export const useLendMaterial = (
  productionRunId: string,
  options?: UseMutationOptions<
    { material_transfer: AdminMaterialTransfer },
    FetchError,
    AdminLendMaterialPayload
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (payload: AdminLendMaterialPayload) =>
      sdk.client.fetch<{ material_transfer: AdminMaterialTransfer }>(
        `/admin/inventory-transfers`,
        {
          method: "POST",
          body: { ...payload, for_production_run_id: productionRunId },
        }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      invalidate(queryClient, productionRunId)
      options?.onSuccess?.(data, variables, _mutateResult, context)
    },
  })
}

/**
 * Count a loan in at the partner, or a return in at home — the call that
 * actually moves the stock. Omitting `received_quantity` means "all of it".
 */
export const useReceiveMaterialTransfer = (
  productionRunId: string,
  options?: UseMutationOptions<
    AdminMaterialReceipt,
    FetchError,
    { transferId: string; received_quantity?: number; notes?: string }
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ transferId, ...body }) =>
      sdk.client.fetch<AdminMaterialReceipt>(
        `/admin/inventory-transfers/${transferId}/receive`,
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
 * Cancel a loan still on its way, or a drafted return the partner will keep.
 * Moves no stock. A cancelled return is final — it is not drafted again.
 */
export const useCancelMaterialTransfer = (
  productionRunId: string,
  options?: UseMutationOptions<
    { material_transfer: AdminMaterialTransfer },
    FetchError,
    { transferId: string; reason: string }
  >
) => {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ transferId, reason }) =>
      sdk.client.fetch<{ material_transfer: AdminMaterialTransfer }>(
        `/admin/inventory-transfers/${transferId}/cancel`,
        { method: "POST", body: { reason } }
      ),
    ...options,
    onSuccess: (data, variables, _mutateResult, context) => {
      invalidate(queryClient, productionRunId)
      options?.onSuccess?.(data, variables, _mutateResult, context)
    },
  })
}
