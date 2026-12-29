import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/** "Receive B2B buying requests", one switch per shop (#2984). Kept on JYT, also for a dedicated store. */
export type B2bRequestSetting = {
  store_id: string
  name: string | null
  receives_b2b_requests: boolean
}

const KEY = ["partner-b2b-request-settings"] as const
const PATH = "/partners/b2b-request-settings"

export const useB2bRequestSettings = () =>
  useQuery({
    queryKey: KEY,
    queryFn: async () => (await sdk.client.fetch<{ stores: B2bRequestSetting[] }>(PATH, { method: "GET" })).stores,
  })

export const useUpdateB2bRequestSetting = () =>
  useMutation<B2bRequestSetting[], Error, { store_id: string; receives_b2b_requests: boolean }>({
    mutationFn: async (body) =>
      (await sdk.client.fetch<{ stores: B2bRequestSetting[] }>(PATH, { method: "POST", body })).stores,
    // The server answers with what it stored; show that, not what was pressed.
    onSuccess: (stores) => queryClient.setQueryData(KEY, stores),
  })
