import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/** "Receive B2B buying requests", one switch per shop (#2984). Kept on JYT, also for a dedicated store. */
export type B2bRequestSetting = {
  store_id: string
  name: string | null
  /** JYT lets this shop take buying requests. */
  allowed: boolean
  receives_b2b_requests: boolean
}

type Answer = { stores: B2bRequestSetting[]; refund_days: number; deposit_percent: number }

const KEY = ["partner-b2b-request-settings"] as const
const PATH = "/partners/b2b-request-settings"

export const useB2bRequestSettings = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => sdk.client.fetch<Answer>(PATH, { method: "GET" }),
  })

export const useUpdateB2bRequestSetting = () =>
  useMutation<Answer, Error, { store_id: string; receives_b2b_requests: boolean }>({
    mutationFn: (body) => sdk.client.fetch<Answer>(PATH, { method: "POST", body }),
    // The server answers with what it stored; show that, not what was pressed.
    onSuccess: (saved) => queryClient.setQueryData(KEY, saved),
  })
