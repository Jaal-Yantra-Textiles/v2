import { useQuery } from "@tanstack/react-query"

import type { DedicatedServerStatus } from "../../../lib/dedicated-server-status"
import { sdk } from "../../lib/config"

/** What the partner sees in Settings → Dedicated server. */
export const useDedicatedServer = (partnerId: string) =>
  useQuery({
    queryKey: ["admin_partner_dedicated_server", partnerId],
    queryFn: () =>
      sdk.client.fetch<DedicatedServerStatus>(`/admin/partners/${partnerId}/dedicated-server`, { method: "GET" }),
    enabled: !!partnerId,
    retry: false,
  })
