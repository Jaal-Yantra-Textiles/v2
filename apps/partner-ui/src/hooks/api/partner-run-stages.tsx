import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client/client"
import { queryClient } from "../../lib/query-client"
import { queryKeysFactory } from "../../lib/query-key-factory"
import { partnerEstimateRequestsQueryKeys } from "./partner-estimate-requests"

/**
 * #2935 — a producer's job in stages (stitching, then embroidery). Each maker's
 * run is a stage: it can wait for the earlier maker's pieces, hand its own
 * pieces on, and receive material the producer lends it.
 */
export const partnerRunStagesQueryKeys = queryKeysFactory("partner-run-stages" as const)

export type StageShipment = {
  carrier: string | null
  awb: string | null
  tracking_url: string | null
  label_url: string | null
  status: string | null
}

export type StageTransfer = {
  id: string
  production_run_id: string | null
  inventory_item_id?: string | null
  quantity: number
  received_quantity: number | null
  status: "draft" | "in_transit" | "delivered" | "cancelled"
  from_location_id: string
  to_location_id: string | null
  shipped_at: string | null
  received_at: string | null
  notes: string | null
  carrier_state: "not_booked" | "waiting_confirm" | "booked" | "unresolved"
  shipment: StageShipment | null
}

export type StageWaitReason = "not_finished" | "not_received" | "missing" | "cancelled"

export type RunStage = {
  run_id: string
  status: string
  viewer_role: "maker" | "producer"
  waiting: boolean
  waiting_on: { run_id: string; reason: StageWaitReason }[]
  waiting_reason: string | null
  /** Pieces coming to this stage from the earlier one. */
  incoming: StageTransfer[]
  /** Pieces this stage has sent on. */
  outgoing: StageTransfer[]
  /** Material the producer lent this stage. */
  materials_incoming: StageTransfer[]
  next_stages: { run_id: string; status: string; maker: { id: string; name: string | null } }[]
}

export const useRunStage = (runId: string | null | undefined, enabled = true) => {
  const { data, ...rest } = useQuery({
    queryKey: partnerRunStagesQueryKeys.detail(runId ?? ""),
    enabled: enabled && !!runId,
    queryFn: async () =>
      await sdk.client.fetch<{ stage: RunStage }>(`/partners/production-runs/${runId}/stage`, { method: "GET" }),
  })
  return { stage: data?.stage ?? null, ...rest }
}

const refreshStages = async () => {
  await queryClient.invalidateQueries({ queryKey: partnerRunStagesQueryKeys.all })
  await queryClient.invalidateQueries({ queryKey: partnerEstimateRequestsQueryKeys.lists() })
  await queryClient.invalidateQueries({ queryKey: ["partner-production-runs"] })
}

export type HandoverPayload = {
  to_run_id?: string
  carrier?: string
  quantity?: number
  weight_grams?: number
  notes?: string
}

/** Send this stage's pieces to the next stage's maker (our courier, or by hand). */
export const useStageHandover = (runId: string) =>
  useMutation<{ handover: any; next_stage_run_id: string }, FetchError, HandoverPayload>({
    mutationFn: async (body) =>
      await sdk.client.fetch(`/partners/production-runs/${runId}/stage/handover`, { method: "POST", body }),
    onSuccess: refreshStages,
  })

/** The pieces from the earlier stage arrived. Starts this job if the earlier one is finished. */
export const useStageReceive = (runId: string) =>
  useMutation<
    { received: any; release: { result: string; reason?: string } | null },
    FetchError,
    { transfer_id: string; received_quantity?: number; notes?: string }
  >({
    mutationFn: async (body) =>
      await sdk.client.fetch(`/partners/production-runs/${runId}/stage/receive`, { method: "POST", body }),
    onSuccess: refreshStages,
  })

/** Count in material the producer lent this job. */
export const useStageReceiveMaterial = (runId: string) =>
  useMutation<{ received: any }, FetchError, { transfer_id: string; received_quantity?: number; notes?: string }>({
    mutationFn: async (body) =>
      await sdk.client.fetch(`/partners/production-runs/${runId}/stage/receive-material`, { method: "POST", body }),
    onSuccess: refreshStages,
  })

export type MaterialHandoffPayload = {
  run_id: string
  inventory_item_id: string
  quantity: number
  carrier?: string
  weight_grams?: number
  return_leftovers?: boolean
  notes?: string
}

/** The producer lends this design's material to a maker's job. */
export const useMaterialHandoff = (designId: string) =>
  useMutation<{ material_handoff: any; courier: any; courier_error: string | null }, FetchError, MaterialHandoffPayload>({
    mutationFn: async (body) =>
      await sdk.client.fetch(`/partners/designs/${designId}/material-handoffs`, { method: "POST", body }),
    onSuccess: refreshStages,
  })
