import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { productionRunQueryKeys } from "./production-runs"

/**
 * Where a finished run's goods are sent, set by staff: a stock location, or
 * the customer of an order. The partner reads it on the run and their goods
 * transfer goes there.
 */
export type RunSendToView = {
  kind: "location" | "customer"
  name: string | null
  summary: string | null
  location_id: string | null
  address_1: string | null
  address_2: string | null
  city: string | null
  province: string | null
  postal_code: string | null
  country_code: string | null
  phone: string | null
  missing: string[]
}

export type RunSendToResponse = {
  production_run_id: string
  send_to_kind: "location" | "customer" | null
  send_to_location_id: string | null
  send_to_set_by?: "jyt" | "producer" | "default" | null
  send_to_order_id: string | null
  send_to: RunSendToView | null
}

export type SetRunSendToBody = {
  kind: "location" | "customer" | null
  location_id?: string | null
  order_id?: string | null
}

const key = (runId: string) => ["production-run-send-to", runId]

export const useRunSendTo = (runId: string, enabled = true) =>
  useQuery({
    queryKey: key(runId),
    enabled: enabled && !!runId,
    queryFn: () =>
      sdk.client.fetch<RunSendToResponse>(`/admin/production-runs/${runId}/send-to`, {
        method: "GET",
      }),
  })

export const useSetRunSendTo = (runId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: SetRunSendToBody) =>
      sdk.client.fetch<RunSendToResponse>(`/admin/production-runs/${runId}/send-to`, {
        method: "POST",
        body,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: key(runId) })
      qc.invalidateQueries({ queryKey: productionRunQueryKeys.detail(runId) })
    },
  })
}
