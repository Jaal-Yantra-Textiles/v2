import { FetchError } from "@medusajs/js-sdk"
import { useMutation, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { queryClient } from "../../lib/query-client"

export type DesignVersion = {
  id: string
  name: string | null
  status: string | null
  revision_number: number | null
  revision_notes: string | null
  created_at: string
}

export const useDesignVersions = (designId: string, enabled = true) =>
  useQuery({
    queryKey: ["partner-designs", "versions", designId],
    enabled: enabled && !!designId,
    queryFn: () =>
      sdk.client.fetch<{ design_id: string; lineage: DesignVersion[] }>(`/partners/designs/${designId}/revisions`, {
        method: "GET",
      }),
  })

/** Makes a new version; the one it came from is kept and marked replaced. */
export const useReviseDesign = (designId: string) =>
  useMutation<{ design: { id?: string; design?: { id: string } } }, FetchError, { revision_notes: string }>({
    mutationFn: async (body) =>
      await sdk.client.fetch(`/partners/designs/${designId}/revise`, { method: "POST", body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["partner-designs"] }),
  })
