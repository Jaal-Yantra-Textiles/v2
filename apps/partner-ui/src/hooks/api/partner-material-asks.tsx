import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"
import { jytMaterialsQueryKeys } from "./partner-jyt-materials"

/** What you asked JYT for because it had none or no price, and the answer. Holds and bills nothing. */
export type MaterialAsk = {
  id: string
  design_id: string | null
  inventory_item_id: string | null
  fabric: string
  quantity: number
  unit: string
  needed_by: string | null
  note: string | null
  status: "open" | "answered" | "closed"
  answer: string | null
  created_at: string
}

const refresh = () => queryClient.invalidateQueries({ queryKey: jytMaterialsQueryKeys.all })

export const useMaterialAsks = (designId: string, enabled = true) => {
  const { data, ...rest } = useQuery({
    queryKey: jytMaterialsQueryKeys.list({ asks: true, design: designId }),
    queryFn: () => sdk.client.fetch<{ asks: MaterialAsk[] }>(`/partners/purchases/jyt-asks`, { method: "GET", query: { design_id: designId } }),
    enabled,
  })
  return { ...rest, asks: data?.asks ?? [] }
}

export type CreateMaterialAskPayload = {
  inventory_item_id?: string
  fabric?: string
  design_id: string
  quantity: number
  needed_by?: string
  note?: string
}

export const useCreateMaterialAsk = () =>
  useMutation<{ ask: MaterialAsk }, FetchError, CreateMaterialAskPayload>({
    mutationFn: (body) => sdk.client.fetch(`/partners/purchases/jyt-asks`, { method: "POST", body }),
    onSuccess: refresh,
  })

export const useCloseMaterialAsk = () =>
  useMutation<{ ask: MaterialAsk }, FetchError, string>({
    mutationFn: (id) => sdk.client.fetch(`/partners/purchases/jyt-asks/${id}/close`, { method: "POST" }),
    onSuccess: refresh,
  })
