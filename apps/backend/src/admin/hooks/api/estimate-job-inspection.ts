import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { sdk } from "../../lib/config"
import { productionRunQueryKeys } from "./production-runs"

/** JYT's paid inspection on a maker's job: what we owe the producer, and what we already sent. */
export type InspectionMeasurement = { what: string; asked: number | null; found: number; unit: string }

export type InspectionReport = {
  id: string
  result: "passed" | "failed"
  notes: string | null
  photos: string[]
  measurements: InspectionMeasurement[]
  created_at: string
}

export type JobInspection = {
  price: { fee: number; gst: number; amount: number }
  waiting_since: string | null
  inspected_at: string | null
  reports: InspectionReport[]
}

type EstimateJob = { id: string; producer: { name: string | null }; inspection: JobInspection | null }

const key = (jobId: string) => ["estimate-job-inspection", jobId]

export const useJobInspection = (jobId: string | null) =>
  useQuery({
    queryKey: key(jobId ?? ""),
    enabled: !!jobId,
    queryFn: () => sdk.client.fetch<{ estimate_job: EstimateJob }>(`/admin/estimate-jobs/${jobId}`, { method: "GET" }),
  })

export const useRecordInspection = (jobId: string, runId: string) => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { result: "passed" | "failed"; notes: string; photos: string[]; measurements: InspectionMeasurement[] }) =>
      sdk.client.fetch(`/admin/estimate-jobs/${jobId}/inspection`, { method: "POST", body }),
    // Also after a refusal: someone else may have sent it.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: key(jobId) })
      qc.invalidateQueries({ queryKey: productionRunQueryKeys.detail(runId) })
    },
  })
}
