import { FetchError } from "@medusajs/js-sdk"
import {
  QueryKey,
  UseMutationOptions,
  UseQueryOptions,
  useMutation,
  useQuery,
} from "@tanstack/react-query"
import qs from "qs"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { extractErrorMessage } from "../../lib/extract-error-message"

const PARTNER_PRODUCTION_RUNS_QUERY_KEY = "partner-production-runs" as const

export const partnerProductionRunsQueryKeys = queryKeysFactory(
  PARTNER_PRODUCTION_RUNS_QUERY_KEY
)

export type PartnerProductionRun = Record<string, any> & {
  id: string
  status?: string | null
  run_type?: "production" | "sample" | null
  role?: string | null
  quantity?: number | null
  design_id?: string | null
  partner_id?: string | null
  parent_run_id?: string | null
  accepted_at?: string | null
  started_at?: string | null
  finished_at?: string | null
  completed_at?: string | null
  created_at?: string
  updated_at?: string
  metadata?: Record<string, any> | null
  tasks?: Array<Record<string, any>>
  /** Where JYT said the finished goods go. Null/absent = not said yet. */
  send_to?: PartnerRunSendTo | null
  send_to_set_by?: "jyt" | "producer" | null
}

export type PartnerRunSendTo = {
  kind: "location" | "customer"
  name?: string | null
  summary?: string | null
  location_id?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  province?: string | null
  postal_code?: string | null
  country_code?: string | null
  phone?: string | null
  missing?: string[]
}

export type ListPartnerProductionRunsParams = {
  limit?: number
  offset?: number
  status?: string
  role?: string
  run_type?: "production" | "sample"
  design_id?: string
  /** Cancelled runs are hidden unless this is true or `status` names them. */
  include_cancelled?: boolean
}

export type PartnerProductionRunsListResponse = {
  production_runs: PartnerProductionRun[]
  count: number
  limit: number
  offset: number
}

export type PartnerProductionRunDetailResponse = {
  /** The order this run is shown on. Null for an old run that has none. */
  unified_order_id?: string | null
  production_run: PartnerProductionRun
  tasks: Array<Record<string, any>>
}

export type PartnerAcceptProductionRunResponse = {
  result?: any
}

const buildQuery = (params?: Record<string, any>) => {
  const query = qs.stringify(params || {}, { skipNulls: true })
  return query ? `?${query}` : ""
}

export const usePartnerProductionRuns = (
  params?: ListPartnerProductionRunsParams,
  options?: Omit<
    UseQueryOptions<
      PartnerProductionRunsListResponse,
      FetchError,
      PartnerProductionRunsListResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerProductionRunsQueryKeys.list(params),
    queryFn: async () => {
      const q = buildQuery(params)
      return await sdk.client.fetch<PartnerProductionRunsListResponse>(
        `/partners/production-runs${q}`,
        { method: "GET" }
      )
    },
    ...options,
  })

  return {
    ...data,
    production_runs: data?.production_runs ?? [],
    ...rest,
  }
}

export const usePartnerProductionRun = (
  id: string,
  options?: Omit<
    UseQueryOptions<
      PartnerProductionRunDetailResponse,
      FetchError,
      PartnerProductionRunDetailResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerProductionRunsQueryKeys.detail(id),
    queryFn: async () =>
      await sdk.client.fetch<PartnerProductionRunDetailResponse>(
        `/partners/production-runs/${id}`,
        { method: "GET" }
      ),
    enabled: !!id,
    ...options,
  })

  return {
    ...data,
    production_run: data?.production_run,
    unified_order_id: data?.unified_order_id,
    tasks: data?.tasks ?? data?.production_run?.tasks ?? [],
    ...rest,
  }
}

const createRunMilestoneHook = (action: string) => {
  return (
    id: string,
    options?: UseMutationOptions<any, FetchError, void>
  ) => {
    const { onSuccess, ...restOptions } = options || {}
    return useMutation({
      mutationFn: async () =>
        await sdk.client.fetch<any>(
          `/partners/production-runs/${id}/${action}`,
          { method: "POST" }
        ),
      onSuccess: (data, variables, onMutateResult, context) => {
        // Invalidate and refetch all production run queries
        queryClient.invalidateQueries({
          queryKey: partnerProductionRunsQueryKeys.lists(),
        })
        queryClient.invalidateQueries({
          queryKey: partnerProductionRunsQueryKeys.detail(id),
        })
        queryClient.refetchQueries({
          queryKey: partnerProductionRunsQueryKeys.lists(),
        })
        queryClient.refetchQueries({
          queryKey: partnerProductionRunsQueryKeys.detail(id),
        })
        // Also refresh tasks and design data so the UI updates everywhere
        queryClient.invalidateQueries({ queryKey: ["partner-assigned-tasks"] })
        queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
        onSuccess?.(data, variables, onMutateResult, context)
      },
      ...restOptions,
    })
  }
}

export const useAcceptPartnerProductionRun = createRunMilestoneHook("accept")
export const useStartPartnerProductionRun = createRunMilestoneHook("start")

export type DeclineReason = "capacity" | "materials_unavailable" | "scheduling_conflict" | "other"

/** The maker turns a job down before accepting it. The run leaves their list for good. */
export const useDeclinePartnerProductionRun = (id: string) =>
  useMutation<unknown, FetchError, { reason: DeclineReason; notes?: string }>({
    mutationFn: async (body) =>
      await sdk.client.fetch(`/partners/production-runs/${id}/decline`, { method: "POST", body }),
    onSuccess: () => {
      // Removed, not refetched: the run is no longer theirs to open.
      queryClient.removeQueries({ queryKey: partnerProductionRunsQueryKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
      queryClient.invalidateQueries({ queryKey: ["partner-asks"] })
    },
  })

// Finish hook accepts optional body (notes)
export const useFinishPartnerProductionRun = (
  id: string,
  options?: UseMutationOptions<any, FetchError, any>
) => {
  const { onSuccess, ...restOptions } = options || {}
  return useMutation({
    mutationFn: async (body?: any) =>
      await sdk.client.fetch<any>(
        `/partners/production-runs/${id}/finish`,
        { method: "POST", body: body || {} }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.lists() })
      queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.detail(id) })
      queryClient.refetchQueries({ queryKey: partnerProductionRunsQueryKeys.lists() })
      queryClient.refetchQueries({ queryKey: partnerProductionRunsQueryKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: ["partner-assigned-tasks"] })
      queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
      queryClient.invalidateQueries({ queryKey: ["partner-consumption-logs"] })
      onSuccess?.(data, variables, onMutateResult, context)
    },
    ...restOptions,
  })
}

// Complete hook accepts optional body (consumptions, cost estimate, notes)
export const useCompletePartnerProductionRun = (
  id: string,
  options?: UseMutationOptions<any, FetchError, any>
) => {
  const { onSuccess, ...restOptions } = options || {}
  return useMutation({
    mutationFn: async (body?: any) =>
      await sdk.client.fetch<any>(
        `/partners/production-runs/${id}/complete`,
        { method: "POST", body: body || {} }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: partnerProductionRunsQueryKeys.lists(),
      })
      queryClient.invalidateQueries({
        queryKey: partnerProductionRunsQueryKeys.detail(id),
      })
      queryClient.refetchQueries({
        queryKey: partnerProductionRunsQueryKeys.lists(),
      })
      queryClient.refetchQueries({
        queryKey: partnerProductionRunsQueryKeys.detail(id),
      })
      queryClient.invalidateQueries({ queryKey: ["partner-assigned-tasks"] })
      queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
      queryClient.invalidateQueries({ queryKey: ["partner-consumption-logs"] })
      onSuccess?.(data, variables, onMutateResult, context)
    },
    ...restOptions,
  })
}

// #826 — advance MANY runs of a collated order in one action, so a partner
// isn't clicking through ten designs one-by-one. Accept / start need no data;
// finish carries the one shared note. Complete stays per-design (it needs each
// run's own output + cost form), walked one design at a time by the caller.
export type BatchAdvanceItem = {
  runId: string
  action: "accept" | "start" | "finish"
  notes?: string
}
/** `failed` keeps the server's reason, so the partner is told WHICH design and WHY. */
export type BatchAdvanceResult = {
  succeeded: string[]
  failed: { runId: string; message: string }[]
}

export const useBatchAdvancePartnerRuns = (
  options?: UseMutationOptions<
    BatchAdvanceResult,
    FetchError,
    { items: BatchAdvanceItem[] }
  >
) => {
  const { onSuccess, ...restOptions } = options || {}
  return useMutation({
    mutationFn: async ({ items }: { items: BatchAdvanceItem[] }) => {
      const results = await Promise.allSettled(
        items.map((it) =>
          sdk.client.fetch<any>(
            `/partners/production-runs/${it.runId}/${it.action}`,
            it.action === "finish"
              ? { method: "POST", body: it.notes ? { notes: it.notes } : {} }
              : { method: "POST" }
          )
        )
      )
      const succeeded: string[] = []
      const failed: { runId: string; message: string }[] = []
      results.forEach((r, i) => {
        if (r.status === "fulfilled") succeeded.push(items[i].runId)
        else failed.push({ runId: items[i].runId, message: extractErrorMessage(r.reason) })
      })
      return { succeeded, failed }
    },
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({
        queryKey: partnerProductionRunsQueryKeys.lists(),
      })
      queryClient.refetchQueries({
        queryKey: partnerProductionRunsQueryKeys.lists(),
      })
      variables.items.forEach((it) => {
        queryClient.invalidateQueries({
          queryKey: partnerProductionRunsQueryKeys.detail(it.runId),
        })
        queryClient.refetchQueries({
          queryKey: partnerProductionRunsQueryKeys.detail(it.runId),
        })
      })
      queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
      queryClient.invalidateQueries({ queryKey: ["partner-assigned-tasks"] })
      onSuccess?.(data, variables, onMutateResult, context)
    },
    ...restOptions,
  })
}

// Roadmap #6 Phase 4 — partner creates a self-approved run on their own design.
export type CreatePartnerProductionRunPayload = {
  quantity?: number
  run_type?: "production" | "sample"
  /** #2753 — always in_house; another maker makes a design through maker estimates. */
  execution_mode: "in_house"
  /** The run's steps, in order. Left out: JYT's usual steps. */
  task_template_ids?: string[]
}

export type CreatePartnerProductionRunResult = {
  production_run: PartnerProductionRun
  /** The run was made but its steps were not: say so. */
  steps_error?: string | null
}

export const useCreatePartnerProductionRun = (
  designId: string,
  options?: UseMutationOptions<
    CreatePartnerProductionRunResult,
    FetchError,
    CreatePartnerProductionRunPayload
  >
) => {
  return useMutation({
    ...options,
    mutationFn: async (payload) =>
      sdk.client.fetch<CreatePartnerProductionRunResult>(
        `/partners/designs/${designId}/production-runs`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (data, variables, onMutateResult, context) => {
      await queryClient.invalidateQueries({
        queryKey: partnerProductionRunsQueryKeys.lists(),
      })
      options?.onSuccess?.(data, variables, onMutateResult, context)
    },
  })
}

// Roadmap #6 Phase 5 — partner reads a run's cost-summary (admin parity).
export type PartnerRunCostSummary = {
  cost_summary: {
    production_run_id: string
    design_id: string
    status: string
    quantity: number
    produced_quantity: number | null
    material: { total: number; items: any[] }
    energy: { total: number; breakdown: any[] }
    labor: { total: number; total_hours: number; rate_per_hour: number | null }
    partner: { estimate: number | null; cost_type: string; total: number | null }
    grand_total: number | null
    cost_per_unit: number | null
    total_consumption_logs: number
  }
}

export const usePartnerRunCostSummary = (
  runId: string,
  options?: Omit<
    UseQueryOptions<
      PartnerRunCostSummary,
      FetchError,
      PartnerRunCostSummary,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: ["partner-run-cost-summary", runId],
    queryFn: async () =>
      sdk.client.fetch<PartnerRunCostSummary>(
        `/partners/production-runs/${runId}/cost-summary`,
        { method: "GET" }
      ),
    ...options,
  })
  return { cost_summary: data?.cost_summary, ...rest }
}

// #2401 — the profit share on a partner run made with our material (#2322).
// `percent: null` (and `summary.owed: null`) means there is no deal on this
// run: the screen hides everything rather than showing ₹0 owed.
export type PartnerProfitShareStatus =
  | "none"
  | "no_sales"
  | "open"
  | "settled"
  | "overpaid"

export type PartnerProfitShareSale = {
  id: string
  production_run_id: string
  partner_id: string | null
  quantity: number | string
  /** May arrive as a string / bigNumber — coerce with `Number`. */
  unit_price: number | string
  currency_code: string
  sold_at: string
  note: string | null
  reported_by: "admin" | "partner"
  actor_id: string | null
}

export type PartnerProfitShareSettlement = {
  id: string
  amount: number | string
  currency_code: string
  paid_at: string
  reference: string | null
  receipt_url: string | null
  note: string | null
}

export type PartnerProfitShareSummary = {
  percent: number | null
  currency_code: string
  run_quantity: number | null
  sold_quantity: number
  unsold_quantity: number | null
  gross_sales: number
  owed: number | null
  paid: number
  balance: number | null
  status: PartnerProfitShareStatus
  /** Mixed currencies across rows — the server refuses to sum them. */
  currency_mismatch: boolean
  working: string[]
}

export type PartnerProfitShare = {
  production_run_id: string
  partner_id: string | null
  percent: number | null
  sales: PartnerProfitShareSale[]
  settlements: PartnerProfitShareSettlement[]
  summary: PartnerProfitShareSummary
}

export type PartnerProfitShareResponse = { profit_share: PartnerProfitShare }

export type ReportPartnerSalePayload = {
  quantity: number
  unit_price: number
  currency_code?: string
  /** ISO datetime WITH an offset — the server rejects a bare date. */
  sold_at?: string
  note?: string
}

export type ReportPartnerSaleResponse = {
  sale: PartnerProfitShareSale
  profit_share: PartnerProfitShare
}

export const partnerRunProfitShareQueryKey = (runId: string) =>
  ["partner-run-profit-share", runId] as const

export const usePartnerRunProfitShare = (
  runId: string,
  options?: Omit<
    UseQueryOptions<
      PartnerProfitShareResponse,
      FetchError,
      PartnerProfitShareResponse,
      QueryKey
    >,
    "queryFn" | "queryKey"
  >
) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerRunProfitShareQueryKey(runId),
    queryFn: async () =>
      sdk.client.fetch<PartnerProfitShareResponse>(
        `/partners/production-runs/${runId}/profit-share`,
        { method: "GET" }
      ),
    enabled: !!runId,
    ...options,
  })
  return { profit_share: data?.profit_share, ...rest }
}

export const useReportPartnerSale = (
  runId: string,
  options?: UseMutationOptions<
    ReportPartnerSaleResponse,
    FetchError,
    ReportPartnerSalePayload
  >
) => {
  const { onSuccess, ...restOptions } = options || {}
  return useMutation({
    mutationFn: async (payload: ReportPartnerSalePayload) =>
      sdk.client.fetch<ReportPartnerSaleResponse>(
        `/partners/production-runs/${runId}/profit-share/sales`,
        { method: "POST", body: payload }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      // The POST returns the fresh profit share — show it at once, then let
      // the refetch confirm it.
      if (data?.profit_share) {
        queryClient.setQueryData<PartnerProfitShareResponse>(
          partnerRunProfitShareQueryKey(runId),
          { profit_share: data.profit_share }
        )
      }
      queryClient.invalidateQueries({
        queryKey: partnerRunProfitShareQueryKey(runId),
      })
      onSuccess?.(data, variables, onMutateResult, context)
    },
    ...restOptions,
  })
}

/**
 * Founder 2026-12-28 (swap shape A): the PRODUCER moves their job off a maker
 * whose run has had no progress for 10 days. `makerRunId` is the MAKER's run
 * (estimate_job.maker_run.id); `producerRunId` is the producer's own run, whose
 * page shows the job. The new maker gets the rest at the old agreed rate.
 */
export const useSwapJobMaker = (
  makerRunId: string,
  producerRunId: string,
  options?: UseMutationOptions<{ swap: Record<string, any> }, FetchError, { new_maker_id: string; reason: string }>
) => {
  const { onSuccess, ...restOptions } = options || {}
  return useMutation({
    mutationFn: async (body) =>
      await sdk.client.fetch<{ swap: Record<string, any> }>(
        `/partners/production-runs/${makerRunId}/swap-maker`,
        { method: "POST", body }
      ),
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.detail(producerRunId) })
      queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.lists() })
      onSuccess?.(data, variables, onMutateResult, context)
    },
    ...restOptions,
  })
}

/** Uploads photos against a run without putting them on it. */
export const uploadRunFiles = async (runId: string, files: File[]) => {
  const formData = new FormData()
  for (const f of files) formData.append("files", f)
  return await sdk.client.fetch<{ files: Array<{ id?: string; url: string }> }>(
    `/partners/production-runs/${runId}/media`,
    {
      method: "POST",
      // Let the browser set the multipart boundary.
      headers: { "content-type": null } as any,
      body: formData,
    }
  )
}

/**
 * Founder 2026-12-28: a producer (or the maker) puts photos on the job's run.
 * Uploads the files, then attaches them to the run's design.
 */
export const useAddRunPhotos = (
  runId: string,
  options?: UseMutationOptions<{ files: Array<{ id?: string; url: string }> }, FetchError, File[]>
) => {
  const { onSuccess, ...restOptions } = options || {}
  return useMutation({
    mutationFn: async (files) => {
      const uploaded = await uploadRunFiles(runId, files)
      if (uploaded.files?.length) {
        await sdk.client.fetch(`/partners/production-runs/${runId}/media/attach`, {
          method: "POST",
          body: { media_files: uploaded.files.map((f) => ({ id: f.id, url: f.url })) },
        })
      }
      return uploaded
    },
    onSuccess: (data, variables, onMutateResult, context) => {
      queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
      queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.details() })
      onSuccess?.(data, variables, onMutateResult, context)
    },
    ...restOptions,
  })
}
