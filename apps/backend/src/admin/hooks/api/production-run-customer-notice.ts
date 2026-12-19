import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { productionRunQueryKeys } from "./production-runs"

/**
 * The "Production complete" email to the customer of a run's design
 * (founder 2026-12-19). GET says who would get it or why it cannot go;
 * POST queues it (force = send again).
 */
export type RunCustomerNotice = {
  status:
    | "queued"
    | "would_queue"
    | "already_queued"
    | "already_sent"
    | "not_completed"
    | "no_design"
    | "no_customer"
    | "stages_pending"
  message: string
  production_run_id: string
  design_id: string | null
  design_name: string | null
  customer: { id: string; email: string | null; name: string | null } | null
  notice_key: string | null
  pending_run_ids: string[]
  sent_at: string | null
}

const key = (runId: string) => ["production-run-customer-notice", runId]

export const useRunCustomerNotice = (runId: string, enabled = true) =>
  useQuery({
    queryKey: key(runId),
    enabled,
    queryFn: () =>
      sdk.client.fetch<{ notice: RunCustomerNotice }>(
        `/admin/production-runs/${runId}/notify-customer`,
        { method: "GET" }
      ),
  })

export const useNotifyRunCustomer = (runId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { force?: boolean }) =>
      sdk.client.fetch<{ notice: RunCustomerNotice }>(
        `/admin/production-runs/${runId}/notify-customer`,
        { method: "POST", body }
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key(runId) })
      qc.invalidateQueries({ queryKey: [...productionRunQueryKeys.detail(runId), "activities"] })
    },
  })
}
