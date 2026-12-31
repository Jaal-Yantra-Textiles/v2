import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import type { JobInspection } from "../../lib/inspection"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import type { SampleFabric } from "./partner-estimate-requests"
import { partnerProductionRunsQueryKeys, uploadRunFiles } from "./partner-production-runs"

/** GET /partners/production-runs/:id/quality-failures — as its maker, or the producer who hired them. */
export type RunQualityFailure = {
  id: string
  quantity: number
  fault: "maker" | "not_maker"
  reason: string
  notes: string | null
  photos: string[] | null
  status: "open" | "rework" | "reworked" | "deducted" | "waived"
  rework_tries: number
  rework_task_id?: string | null
  created_at: string
  /** Who counted these. Absent on older servers. */
  reported_by?: "jyt" | "producer" | "maker"
  /** The maker's own money: never sent to the producer. */
  amount?: number | string | null
  currency_code?: string | null
}

export type RunJobCheck = {
  id: string
  result: "passed" | "failed"
  outcome: "rework" | "money_back" | "partial_credit" | "asked_maker" | null
  /** A failed sample: what the maker answered, and what JYT decided. Absent on older servers. */
  fault_answer?: "agreed" | "disagreed" | "no_answer" | null
  fault_answer_note?: string | null
  fault_decision?: "maker" | "not_maker" | null
  fault_decision_reason?: string | null
  /** A sample in several fabrics: the names of those not right, and what the producer wants for them. */
  failed_fabrics?: string[]
  failed_remedy?: "redo" | "credit" | null
  notes: string | null
  photos: string[]
  by: "producer" | "jyt"
  created_at: string
}

export type RunPayHoldReason =
  | "awaiting_quality_check"
  | "bill_not_paid"
  | "job_cancelled"
  | "failure_report_open"
  | "quality_failure_open"
  | "held_until_not_reached"

export type RunQuality = {
  viewer: "maker" | "producer"
  quality_failures: RunQualityFailure[]
  count: number
  /** A maker's job for a producer; null on JYT's own runs. */
  job: {
    id: string
    state: "awaiting_payment" | "with_maker" | "with_jyt_inspection" | "awaiting_check" | "fault_asked" | "fault_with_jyt" | "rework" | "checked" | "cancelled"
    /** Failing a sample asks its maker first. Absent on older servers. */
    is_sample?: boolean
    /** The sample is made in several fabrics. Absent on older servers. */
    fabrics?: SampleFabric[]
    /** Until when the maker can answer about a failed sample. */
    fault_answer_by?: string | null
    reworks_used: number
    reworks_allowed: number
    rework_task_id: string | null
    checks: RunJobCheck[]
    /** Producer only: JYT's paid inspection. Absent on older servers. */
    inspection?: JobInspection | null
  } | null
  pay_hold: {
    reason: RunPayHoldReason
    amount: number
    currency_code: string
    held_until: string | null
  } | null
  /** Producer only: the maker's pay waits for the report they made. */
  maker_pay_waits?: boolean
  /** Producer only: until when they can report failed pieces, and how many are left to report. */
  report?: { open: boolean; until: string; pieces_left: number } | null
}

export const runQualityQueryKeys = queryKeysFactory("partner-run-quality" as const)

export const useRunQuality = (runId: string) =>
  useQuery({
    queryKey: runQualityQueryKeys.detail(runId),
    enabled: !!runId,
    queryFn: () =>
      sdk.client.fetch<RunQuality>(`/partners/production-runs/${runId}/quality-failures`, { method: "GET" }),
  })

/** The maker answers a failed sample: their mistake (they make another), or not (JYT decides). */
export const useFaultReply = (jobId: string, runId: string) =>
  useMutation<unknown, FetchError, { my_mistake: boolean; note?: string }>({
    mutationFn: (body) => sdk.client.fetch(`/partners/estimate-jobs/${jobId}/fault-reply`, { method: "POST", body }),
    // Also after a refusal: the time to answer may have run out.
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: runQualityQueryKeys.detail(runId) })
      await queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.all })
    },
  })

/** The producer reports pieces that failed after they passed the work. `runId` is the maker's run. */
export const useReportFailedPieces = (runId: string) =>
  useMutation<unknown, FetchError, { quantity: number; reason: string; files: File[] }>({
    mutationFn: async ({ files, ...body }) => {
      const photos = files.length ? (await uploadRunFiles(runId, files)).files.map((f) => f.url) : []
      return await sdk.client.fetch(`/partners/production-runs/${runId}/quality-failures`, {
        method: "POST",
        body: { ...body, ...(photos.length ? { photos } : {}) },
      })
    },
    // Also after a refusal: the week may have run out while the form was open.
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: runQualityQueryKeys.detail(runId) })
      await queryClient.invalidateQueries({ queryKey: partnerProductionRunsQueryKeys.all })
    },
  })
