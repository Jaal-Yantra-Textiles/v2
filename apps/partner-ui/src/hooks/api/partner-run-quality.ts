import { useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryKeysFactory } from "../../lib/query-key-factory"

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
  /** The maker's own money: never sent to the producer. */
  amount?: number | string | null
  currency_code?: string | null
}

export type RunJobCheck = {
  id: string
  result: "passed" | "failed"
  outcome: "rework" | "money_back" | "partial_credit" | null
  notes: string | null
  photos: string[]
  by: "producer" | "jyt"
  created_at: string
}

export type RunPayHoldReason =
  | "awaiting_quality_check"
  | "bill_not_paid"
  | "job_cancelled"
  | "quality_failure_open"
  | "held_until_not_reached"

export type RunQuality = {
  viewer: "maker" | "producer"
  quality_failures: RunQualityFailure[]
  count: number
  /** A maker's job for a producer; null on JYT's own runs. */
  job: {
    id: string
    state: "awaiting_payment" | "with_maker" | "awaiting_check" | "rework" | "checked" | "cancelled"
    reworks_used: number
    reworks_allowed: number
    rework_task_id: string | null
    checks: RunJobCheck[]
  } | null
  pay_hold: {
    reason: RunPayHoldReason
    amount: number
    currency_code: string
    held_until: string | null
  } | null
}

export const runQualityQueryKeys = queryKeysFactory("partner-run-quality" as const)

export const useRunQuality = (runId: string) =>
  useQuery({
    queryKey: runQualityQueryKeys.detail(runId),
    enabled: !!runId,
    queryFn: () =>
      sdk.client.fetch<RunQuality>(`/partners/production-runs/${runId}/quality-failures`, { method: "GET" }),
  })
