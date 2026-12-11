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

/**
 * Dye jobs (#2766): fabric sent to a dyer and returned as a dyed colour. Each
 * job is a production run owned by the dyer. The dyer is paid on metres SENT
 * (rate × metres + batch fee), and only after the dyed fabric passes a check.
 */

const DYE_JOBS_QUERY_KEY = "dye-jobs" as const
export const dyeJobQueryKeys = queryKeysFactory(DYE_JOBS_QUERY_KEY)

export type DyeCheckStatus = "awaiting" | "passed" | "failed"
export type DyePayoutHold = "not_settled" | "awaiting_check" | "check_failed"

export type AdminDyeJobListItem = {
  production_run_id: string
  status: string
  /** Saved with just the fabric; no dyer, colour or pay yet. */
  draft: boolean
  partner_id: string | null
  partner_name: string | null
  title: string | null
  target_color: string | null
  metres_sent: number
  /** Counted in at the dyer's unit. */
  metres_received: number | null
  /** Dyed metres that came out. */
  metres_out: number | null
  pay: number | null
  check: DyeCheckStatus | null
  payout_hold: DyePayoutHold | null
  settled_at: string | null
  /** A settle that crashed part-way leaves this stuck; retry cannot clear it. */
  settling: boolean
  settle_problem: string | null
  created_at: string | null
}

export type AdminDyeJobRecord = {
  input_inventory_item_id: string
  output_inventory_item_id: string
  target_color: string
  metres_sent: number
  rate_per_m: number
  batch_fee: number
  pay: number
  from_location_id: string
  dyer_location_id: string
  return_to_origin: boolean
  loan_transfer_id?: string | null
  settled_at?: string | null
  settling?: boolean
  metres_received?: number | null
  metres_out?: number | null
  return_transfer_id?: string | null
  check?: {
    status: DyeCheckStatus
    at?: string | null
    note?: string | null
    by?: string | null
    history?: Array<{ status: DyeCheckStatus; at: string; note: string | null; by: string | null }>
  } | null
  settle_problem?: string | null
  notes?: string | null
}

/** A draft: the fabric, where it is and how much. Nothing has moved. */
export type AdminDyeJobDraftRecord = {
  draft: true
  input_inventory_item_id: string
  from_location_id: string
  metres_sent: number
}

export type AdminDyeJob = {
  production_run_id: string
  status: string
  draft: boolean
  notes: string | null
  partner_id: string | null
  partner_name: string | null
  created_at: string | null
  produced_quantity: number | null
  title: string | null
  dye_job: AdminDyeJobRecord | AdminDyeJobDraftRecord
  payout_hold: DyePayoutHold | null
}

export type AdminCreateDyeJobPayload = {
  input_inventory_item_id: string
  metres: number
  from_location_id: string
  dyer_partner_id: string
  target_color: string
  rate_per_m: number
  batch_fee: number
  return_to_origin: boolean
  output_inventory_item_id?: string
  notes?: string
}

export type AdminCreateDyeJobDraftPayload = {
  input_inventory_item_id: string
  from_location_id: string
  metres: number
  notes?: string
}

export type AdminSendDyeJobPayload = Omit<
  AdminCreateDyeJobPayload,
  "input_inventory_item_id" | "from_location_id" | "metres"
>

export const isDraftRecord = (d: AdminDyeJob["dye_job"]): d is AdminDyeJobDraftRecord =>
  (d as AdminDyeJobDraftRecord)?.draft === true

export type AdminDyeJobsQuery = { partner_id?: string; status?: string }

export const PAYOUT_HOLD_LABEL: Record<DyePayoutHold, string> = {
  not_settled: "Fabric not counted in yet",
  awaiting_check: "Waiting for the check",
  check_failed: "Check failed — redye",
}

export const useDyeJobs = (
  query?: AdminDyeJobsQuery,
  options?: Omit<
    UseQueryOptions<{ dye_jobs: AdminDyeJobListItem[]; count: number }, FetchError, { dye_jobs: AdminDyeJobListItem[]; count: number }, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: dyeJobQueryKeys.list(query),
    queryFn: () =>
      sdk.client.fetch<{ dye_jobs: AdminDyeJobListItem[]; count: number }>("/admin/dye-jobs", {
        method: "GET",
        query,
      }),
    ...options,
  })
  return { ...data, ...rest }
}

export const useDyeJob = (
  id: string,
  options?: Omit<
    UseQueryOptions<{ dye_job: AdminDyeJob }, FetchError, { dye_job: AdminDyeJob }, QueryKey>,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: dyeJobQueryKeys.detail(id),
    queryFn: () => sdk.client.fetch<{ dye_job: AdminDyeJob }>(`/admin/dye-jobs/${id}`, { method: "GET" }),
    ...options,
  })
  return { ...data, ...rest }
}

export const useCreateDyeJob = (
  options?: UseMutationOptions<{ dye_job: any }, FetchError, AdminCreateDyeJobPayload>
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ dye_job: any }>("/admin/dye-jobs", { method: "POST", body: payload }),
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })
}

export const useRecordDyeJobCheck = (
  id: string,
  options?: UseMutationOptions<any, FetchError, { result: "pass" | "fail"; note?: string }>
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch(`/admin/dye-jobs/${id}/check`, { method: "POST", body: payload }),
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })
}

export const useSettleDyeJob = (
  id: string,
  options?: UseMutationOptions<{ settled: boolean; reason?: string }, FetchError, void>
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () =>
      sdk.client.fetch<{ settled: boolean; reason?: string }>(`/admin/dye-jobs/${id}/settle`, {
        method: "POST",
        body: {},
      }),
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })
}

/** Step one: save the fabric as a draft. Nothing moves and no dyer is told. */
export const useCreateDyeJobDraft = (
  options?: UseMutationOptions<{ dye_job: { production_run_id: string } }, FetchError, AdminCreateDyeJobDraftPayload>
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ dye_job: { production_run_id: string } }>("/admin/dye-jobs/drafts", {
        method: "POST",
        body: payload,
      }),
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })
}

/** Step two: choose the dyer, colour and pay, and send. Messages the dyer. */
export const useSendDyeJob = (
  id: string,
  options?: UseMutationOptions<{ dye_job: any }, FetchError, AdminSendDyeJobPayload>
) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload) =>
      sdk.client.fetch<{ dye_job: any }>(`/admin/dye-jobs/${id}/send`, { method: "POST", body: payload }),
    ...options,
    onSuccess: (...args) => {
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })
}

/** Throw away a draft nobody has sent. */
export const useDiscardDyeJobDraft = (id: string, options?: UseMutationOptions<any, FetchError, void>) => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => sdk.client.fetch(`/admin/dye-jobs/${id}`, { method: "DELETE" }),
    ...options,
    onSuccess: (...args) => {
      queryClient.removeQueries({ queryKey: dyeJobQueryKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: dyeJobQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })
}
