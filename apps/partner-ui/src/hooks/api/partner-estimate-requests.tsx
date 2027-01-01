import { FetchError } from "@medusajs/js-sdk"
import { UseMutationOptions, useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import type { FinishedDesignPrice } from "../../lib/finished-price"
import type { JobInspection } from "../../lib/inspection"
import type { PortalParcel } from "../../lib/parcel-line"
import type { EstimateFacets, EstimatePrefill, FullOrderPrice, InquiryVerdict } from "./partner-inquiries"
import { jytMaterialsQueryKeys } from "./partner-jyt-materials"
import { finishedPriceQueryKeys, invalidateBillAndPurchases, type PurchaseBill } from "./partner-purchases"

/**
 * #2753 S2c — a producer asks makers to price their design, and compares the
 * answers. Producer plan + design owner only (the backend decides).
 */
export const partnerEstimateRequestsQueryKeys = queryKeysFactory("partner-estimate-requests" as const)

export type EstimateState = "awaiting" | "declined" | "firm" | "expired" | "accepted" | "turned_down" | "waiting_sample" | "replaced"

/** Fabric on a sample's price. `metres_billed` is more than is used when a smallest amount applies. */
export type SampleFabricLine = {
  inventory_item_id: string
  name: string
  metres_used: number
  metres_billed: number
  price_per_metre: number
  cost: number
  fee: number
  gst: number
  amount: number
  taken: boolean
  line_id: string | null
  location_id: string | null
  earmark_id: string | null
  at_maker: boolean
}

/** Fabric JYT does not have now: paid for when it is here, so it is in no total. */
export type SampleFabricWaiting = {
  inventory_item_id: string
  name: string
  metres_needed: number
  metres_ready: number
  price_per_metre: number
  cost: number
  wait_days: number | null
}

export type SamplePrice = {
  rule: { maker_bps: number; jyt_bps: number; pattern_fee: number }
  fabric: SampleFabricLine[]
  /** Absent on older servers. */
  fabric_waiting?: SampleFabricWaiting[]
  /** Names of JYT fabric that is in none of the sums: it waits, or has no price yet. */
  fabric_not_priced: string[]
  pattern_made_before: boolean
  job: {
    making_amount: number
    maker_extra_amount: number
    pattern_amount: number
    maker_amount: number
    jyt_fee_amount: number
    jyt_fee_gst_amount: number
    rounding: number
    /** What the job puts on the bill. */
    amount: number
  } | null
  /** With the fabric, before the courier. */
  total: number | null
  options: SampleOption[] | null
}
export type SampleOption = Omit<SamplePrice, "options"> & { inventory_item_id: string; name: string; picked: boolean }

/** The maker's own fabric, verified by JYT, for the pieces asked for. */
export type MakerFabric = {
  offer_id: string
  name: string
  photo_urls: string[]
  price_per_metre: number
  metres_per_piece: number
  metres: number
  metres_available: number
  /** The request's fabric it stands in for. */
  instead_of: string | null
  cost: number
  fee: number
  gst: number
  amount: number
  /** Their work and their fabric: what the job puts on the bill. */
  job_amount: number | null
  /** On a sample: the rest of its price. */
  sample_price: SamplePrice | null
  total: number | null
  /** The approved sample was made in it, so the full order is too. */
  required: boolean
  blocked: string | null
  replaced_line_ids: string[]
}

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
  job: {
    maker_run_id: string
    maker_run_status: string
    producer_run_id: string | null
    /** The finished pieces on their way, as the server reads each parcel. */
    delivery?: { parcels: PortalParcel[] } | null
  } | null
  /** S2e — the bill this job is paid through. The maker gets the job once money is in. */
  bill: EstimateBill | null
  /** On a sample: this maker's price for the full order. Absent on older servers. */
  full_order?: FullOrderPrice | null
  /** On a sample: every line of its price. Absent on older servers. */
  sample_price?: SamplePrice | null
  /** Absent on older servers. */
  maker_fabric?: MakerFabric | null
  /** The sample that comes before this price. */
  sample_request_id?: string | null
}

export type EstimateBill = {
  id: string
  status: "awaiting_payment" | "deposit_paid" | "paid" | "cancelled"
  job_status: "awaiting_payment" | "sent" | "cancelled"
  job_state: "awaiting_payment" | "with_maker" | "with_jyt_inspection" | "awaiting_check" | "fault_asked" | "fault_with_jyt" | "rework" | "checked" | "cancelled"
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
  /** JYT's paid inspection: its price and reports. Absent on older servers. */
  inspection?: JobInspection | null
  /** The steps picked for this job; null = JYT's own. Absent on older servers. */
  task_template_ids?: string[] | null
  pay_link: string | null
}

export type SampleFabric = {
  /** Only the producer reads it. */
  inventory_item_id?: string
  name: string
  pieces: number
  state: "passed" | "failed" | "not_checked"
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
  /** `each`: the sample is made once in each fabric. Absent on older servers. */
  fabric_mode?: "all" | "pick_one" | "each"
  full_quantity?: number | null
  /** JYT inspects the pieces for a fee. */
  jyt_inspection?: boolean
  sample?: {
    can_decide: boolean
    /** Why not, in words. */
    blocked: string | null
    decision: { decision: "approve" | "stop"; notes: string | null } | null
    full_request_id: string | null
    /** False while a fabric that failed is not settled, though the good ones can go on. Absent on older servers. */
    can_stop?: boolean
    /** Made in several fabrics: how each one's pieces stand. The full order takes one that passed. */
    fabrics?: SampleFabric[] | null
    full_order_fabric_id?: string | null
  } | null
  /** The full order's request: the sample it came from. */
  sample_of_request_id?: string | null
  sent_by?: "partner" | "staff"
  cancelled_at?: string | null
  cancel_reason?: string | null
  /** JYT's fabric for it, worked out as it is read. */
  fabric?: Array<{ inventory_item_id: string; asked: { state: "in_stock" | "woven_to_order" | "unknown" } }>
  /** The fabrics are a choice; the producer picks one before accepting. */
  fabric_pick?: {
    picked_id: string | null
    can_change: boolean
    options: Array<{ inventory_item_id: string; name: string; photo: string | null; metres_per_piece: number | null }>
  } | null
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
  jyt_inspection?: boolean
  /** The maker's full-order price this sample comes before. */
  instead_of_response_id?: string | null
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

/** Which of the fabrics the sample is made from. Picking another takes an unpaid acceptance back. */
export const usePickSampleFabric = (designId: string) =>
  useMutation<{ estimate_request: EstimateRequest; accept_again: boolean }, FetchError, { request_id: string; inventory_item_id: string }>({
    mutationFn: async ({ request_id, inventory_item_id }) =>
      await sdk.client.fetch(`/partners/designs/${designId}/estimate-requests/${request_id}/fabric`, {
        method: "POST",
        body: { inventory_item_id },
      }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
      // What one piece costs follows the pick.
      void queryClient.invalidateQueries({ queryKey: ["partner-design-inventory"] })
      refreshFabric()
    },
  })

/** After the checked sample: go on with the full order, or stop. Once only. */
export const useDecideSample = (designId: string) =>
  useMutation<unknown, FetchError, { request_id: string; decision: "approve" | "stop"; notes?: string | null; fabric_id?: string | null }>({
    mutationFn: async ({ request_id, decision, notes, fabric_id }) =>
      await sdk.client.fetch(`/partners/designs/${designId}/estimate-requests/${request_id}/sample-decision`, {
        method: "POST",
        body: { decision, notes: notes || undefined, ...(fabric_id ? { fabric_id } : {}) },
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() }),
  })

export type AcceptEstimateResult = {
  accepted: { maker_id: string; total: number; currency_code: string; quantity: number }
  job_id: string
  bill: PurchaseBill
  /** Fabric of the sample that is not in stock now. Absent on older servers. */
  fabric_waiting?: SampleFabricWaiting[]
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
export type CourierTerms = {
  who_pays: "producer" | "not_charged"
  /** Null = not known yet. */
  amount: number | null
  days: number | null
  /** What the producer reads before accepting, word for word. */
  text: string
  own_courier_text: string | null
}

/** Who pays the courier of the finished pieces, and about what. An older server has no answer: nothing is said and nothing is billed. */
export const useCourierTerms = (designId: string, requestId: string, responseId: string) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerEstimateRequestsQueryKeys.detail(requestId, { courier: responseId }),
    queryFn: async () =>
      sdk.client.fetch<{ courier: CourierTerms }>(`/partners/designs/${designId}/estimate-requests/${requestId}/courier-estimate`, {
        method: "GET",
        query: { response_id: responseId },
      }),
    retry: false,
    staleTime: 0,
  })
  return { ...rest, courier: data?.courier ?? null }
}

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
      /** On a sample: the amount shown, so a changed price is refused. */
      expected_amount?: number
      /** The inspection's amount shown, 0 for none. */
      expected_inspection_amount?: number
      /** The maker's own fabric instead of the one on the request. */
      maker_fabric_offer_id?: string
      /** The job's steps, in order. Left out: JYT's steps for the technique. */
      task_template_ids?: string[]
      /** They read that they pay the courier. Never sent otherwise: it is what lets it be billed. */
      courier_terms_shown?: true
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
  options?: UseMutationOptions<{ check: unknown }, FetchError, { result: "passed" | "failed"; notes?: string; photos?: string[]; failed_fabric_ids?: string[]; failed_remedy?: "redo" | "credit" }>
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
