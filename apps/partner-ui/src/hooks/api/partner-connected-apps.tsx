import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

/**
 * #2937 — an AI app (ChatGPT, Claude, …) this partner has connected to their
 * JYT account (GET /partners/connected-apps). No token is ever sent here.
 */
export type PartnerConnectedApp = {
  id: string
  client_name: string | null
  connected_by: string | null
  revoked_at: string | null
  last_used_at: string | null
  access_expires_at: string | null
  refresh_expires_at: string | null
  created_at: string | null
}

const CONNECTED_APPS_QUERY_KEY = ["partner-connected-apps"] as const

export const usePartnerConnectedApps = () =>
  useQuery({
    queryKey: CONNECTED_APPS_QUERY_KEY,
    queryFn: async () => {
      const res = await sdk.client.fetch<{ connected_apps?: PartnerConnectedApp[] }>(
        "/partners/connected-apps",
        { method: "GET" }
      )
      return res.connected_apps ?? []
    },
  })

/** Disconnect an app: it stops working on its very next request. */
export const useDisconnectPartnerConnectedApp = () =>
  useMutation({
    mutationFn: (id: string) =>
      sdk.client.fetch<{ id: string; revoked: boolean }>(
        `/partners/connected-apps/${encodeURIComponent(id)}`,
        { method: "DELETE" }
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: CONNECTED_APPS_QUERY_KEY })
    },
  })
