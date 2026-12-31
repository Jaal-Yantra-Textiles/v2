import { FetchError } from "@medusajs/js-sdk"
import { UseMutationOptions, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import type { FinishedDesignPrice } from "../../lib/finished-price"
import type { EstimateFacets, EstimatePrefill, FullOrderPrice, InquiryVerdict } from "./partner-inquiries"
import { jytMaterialsQueryKeys } from "./partner-jyt-materials"
import { finishedPriceQueryKeys, invalidateBillAndPurchases, type PurchaseBill } from "./partner-purchases"

/**
 * #2753 S2c — a producer asks makers to price their design, and compares the
 * answers. Producer plan + design owner only (the backend decides).
 */
export const partnerEstimateRequestsQueryKeys = queryKeysFactory("partner-estimate-requests" as const)

export type EstimateState = "awaiting" | "declined" | "firm" | "expired" | "accepted" | "turned_down"

export type MakerEstimate = {
  response_id: string
  maker: { id: string; name: string | null }
  state: EstimateState
  /** Why the maker turned the job down, when they did. */
  turned_down_reason?: string | null
  verdict: InquiryVerdict | null
  quantity: number | null
  unit: string | null
  unit_price: number | null
  setup_fee: number | null
  total: number | null
  currency_code: string
  lead_time_days: number | null
  notes: string | null
  firm_until: string | null
  submitted_at: string | null
  from_rate_card: EstimatePrefill | null
  /** S2d — set when the producer took this estimate. */
  accepted_at: string | null
  /** The maker's run this estimate became. */
  production_run_id: string | null
  /** S2d — the job: the maker's run status, and the producer's own run to open. */
  job: { maker_run_id: string; maker_run_status: string; producer_run_id: string | null } | null
  /** S2e — the bill this job is paid through. The maker gets the job once money is in. */
  bill: EstimateBill | null
  /** On a sample: this maker's price for the full order. Absent on older servers. */
  full_order?: FullOrderPrice | null
}

export type EstimateBill = {
  id: string
  status: "awaiting_payment" | "deposit_paid" | "paid" | "cancelled"
  job_status: "awaiting_payment" | "sent" | "cancelled"
  job_state: "awaiting_payment" | "with_maker" | "awaiting_check" | "rework" | "checked" | "cancelled"
  total: number
  /** The total less what came off the bill: owed in all now. */
  owed_total?: number
  paid: number
  /** Steps JYT waived: on the bill, no money asked. */
  waived?: number
  payment_mode: "full" | "deposit"
  deposit_pct: number | null
  due_now: { kind: "full" | "deposit" | "balance"; amount: number } | null
  /** #2753 QC — the balance waits until the producer has checked the maker's work. */
  balance_on_hold: boolean
  /** The producer's "Maker job quality check" task, once the maker has finished. */
  quality_check_task_id: string | null
  quality_checked_at: string | null
  /** The job on the bill (pbjob_…). */
  job_id: string
  /** Set while the maker reworks the pieces after a failed check. */
  rework_task_id: string | null
  reworks_used: number
  reworks_allowed: number
  /** The steps picked for this job; null = JYT's own. Absent on older servers. */
  task_template_ids?: string[] | null
  pay_link: string | null
}

export type EstimateRequest = {
  id: string
  status: "open" | "closed"
  facets: EstimateFacets
  note: string | null
  reference_media_ids: string[]
  created_at: string
  /** #2935 — the request this stage comes after (its maker's pieces come here). */
  after_request_id: string | null
  estimates: MakerEstimate[]
  /** `sample`: `facets.quantity` is the sample's. All absent on older servers. */
  purpose?: "production" | "sample"
  full_quantity?: number | null
  sample?: {
    can_decide: boolean
    /** Why not, in words. */
    blocked: string | null
    decision: { decision: "approve" | "stop"; notes: string | null } | null
    full_request_id: string | null
  } | null
  /** The full order's request: the sample it came from. */
  sample_of_request_id?: string | null
  sent_by?: "partner" | "staff"
  cancelled_at?: string | null
  cancel_reason?: string | null
}

export type CreateEstimateRequestPayload = {
  maker_ids: string[]
  facets: EstimateFacets
  note?: string | null
  reference_media_ids?: string[] | null
  /** #2935 — make this a later stage of another request on the design. */
  after_request_id?: string | null
  purpose?: "production" | "sample"
  full_quantity?: number | null
}

export const useDesignEstimateRequests = (designId: string, enabled = true) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerEstimateRequestsQueryKeys.list({ design_id: designId }),
    enabled: enabled && !!designId,
    queryFn: async () =>
      await sdk.client.fetch<{ estimate_requests: EstimateRequest[]; count: number }>(
        `/partners/designs/${designId}/estimate-requests`,
        { method: "GET" }
      ),
  })
  return { estimate_requests: data?.estimate_requests ?? [], ...rest }
}

export const useCreateEstimateRequest = (
  designId: string,
  options?: UseMutationOptions<{ estimate_request: EstimateRequest }, FetchError, CreateEstimateRequestPayload>
) =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ estimate_request: EstimateRequest }>(
        `/partners/designs/${designId}/estimate-requests`,
        { method: "POST", body: payload }
      ),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })

/** #2947 — one stage of a send: a request, plus which earlier stage it waits for. */
export type EstimateRequestBatchStage = CreateEstimateRequestPayload & {
  /** 0-based index of the stage in the SAME send this one comes after. */
  after_stage?: number | null
}

export type EstimateRequestBatchResult = {
  estimate_requests: EstimateRequest[]
  count: number
  /** Stages that could not be sent after an earlier one already was. */
  not_sent: { stage: number; message: string }[]
}

/**
 * #2947 — send several stages together (stitching to one maker, embroidery to
 * another). Each stage becomes one ordinary estimate request.
 */
export const useCreateEstimateRequestBatch = (
  designId: string,
  options?: UseMutationOptions<EstimateRequestBatchResult, FetchError, { stages: EstimateRequestBatchStage[] }>
) =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      await sdk.client.fetch<EstimateRequestBatchResult>(`/partners/designs/${designId}/estimate-request-batch`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })

/** Add what a sent request left out. Refused once a maker has answered. */
export const useAmendEstimateRequest = (designId: string, requestId: string) =>
  useMutation<{ request: { id: string }; notified: number }, FetchError, Record<string, unknown>>({
    mutationFn: async (body) =>
      await sdk.client.fetch(`/partners/designs/${designId}/estimate-requests/${requestId}`, { method: "POST", body }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() }),
  })

/** Take a request back. Refused once a price on it is accepted. */
export const useCancelEstimateRequest = (designId: string) =>
  useMutation<{ estimate_request: EstimateRequest; told: number }, FetchError, { request_id: string; reason?: string | null }>({
    mutationFn: async ({ request_id, reason }) =>
      await sdk.client.fetch(`/partners/designs/${designId}/estimate-requests/${request_id}/cancel`, {
        method: "POST",
        body: { reason: reason || undefined },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() }),
  })

/** After the checked sample: go on with the full order, or stop. Once only. */
export const useDecideSample = (designId: string) =>
  useMutation<unknown, FetchError, { request_id: string; decision: "approve" | "stop"; notes?: string | null }>({
    mutationFn: async ({ request_id, decision, notes }) =>
      await sdk.client.fetch(`/partners/designs/${designId}/estimate-requests/${request_id}/sample-decision`, {
        method: "POST",
        body: { decision, notes: notes || undefined },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() }),
  })

export type AcceptEstimateResult = {
  accepted: { maker_id: string; total: number; currency_code: string; quantity: number }
  job_id: string
  bill: PurchaseBill
}

/**
 * The finished design's price with each maker who has a firm price: fabric and
 * making together, and which fabric can go on that maker's bill.
 */
export const useFinishedDesignPrice = (designId: string, enabled = true) => {
  const { data, ...rest } = useQuery({
    queryKey: finishedPriceQueryKeys.detail(designId),
    enabled: enabled && !!designId,
    staleTime: 0,
    queryFn: async () =>
      await sdk.client.fetch<{ finished_price: FinishedDesignPrice }>(`/partners/designs/${designId}/finished-price`, {
        method: "GET",
      }),
  })
  return { price: data?.finished_price, ...rest }
}

/** Fabric moves between its own bill and the design's: every screen that shows it reads again. */
const refreshFabric = () => {
  invalidateBillAndPurchases()
  void queryClient.invalidateQueries({ queryKey: jytMaterialsQueryKeys.all })
}

/**
 * #2753 S2d/S2e — take one maker's firm estimate. Puts the job on a bill and
 * returns it with the PayU link; the maker gets the job once the deposit (or
 * full amount) is confirmed.
 */
export const useAcceptEstimate = (
  designId: string,
  options?: UseMutationOptions<
    AcceptEstimateResult,
    FetchError,
    {
      request_id: string
      response_id: string
      payment_mode?: "deposit" | "full"
      /** Fabric to pay for on the same bill. */
      jyt_material_line_ids?: string[]
      purchase_ids?: string[]
      /** The job's steps, in order. Left out: JYT's steps for the technique. */
      task_template_ids?: string[]
    }
  >
) =>
  useMutation({
    ...options,
    mutationFn: async ({ request_id, ...body }) =>
      await sdk.client.fetch<AcceptEstimateResult>(
        `/partners/designs/${designId}/estimate-requests/${request_id}/accept`,
        { method: "POST", body }
      ),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      await queryClient.invalidateQueries({ queryKey: ["partner-production-runs"] })
      await queryClient.invalidateQueries({ queryKey: ["partner-designs"] })
      options?.onSuccess?.(...args)
    },
    // Refused too: the fabric may have been paid for or changed meanwhile.
    onSettled: refreshFabric,
  })

/** #2753 S2e — take back an accepted estimate before paying for it. */
export const useWithdrawEstimate = (
  designId: string,
  options?: UseMutationOptions<{ withdrawn: unknown }, FetchError, { request_id: string }>
) =>
  useMutation({
    ...options,
    mutationFn: async ({ request_id }) =>
      await sdk.client.fetch<{ withdrawn: unknown }>(
        `/partners/designs/${designId}/estimate-requests/${request_id}/withdraw`,
        { method: "POST" }
      ),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      refreshFabric()
      options?.onSuccess?.(...args)
    },
  })

/**
 * #2753 QC — the producer's verdict on the maker's work. Failed asks the maker
 * to rework (up to two times); the third failure returns the money.
 */
export const useEstimateJobCheck = (
  jobId: string,
  options?: UseMutationOptions<{ check: unknown }, FetchError, { result: "passed" | "failed"; notes?: string; photos?: string[] }>
) =>
  useMutation({
    ...options,
    mutationFn: async (payload) =>
      await sdk.client.fetch<{ check: unknown }>(`/partners/estimate-jobs/${jobId}/quality-check`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      options?.onSuccess?.(...args)
    },
  })
