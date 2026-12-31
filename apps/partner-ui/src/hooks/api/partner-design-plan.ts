import { FetchError } from "@medusajs/js-sdk"
import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { sdk } from "../../lib/client"
import { readPlan } from "../../lib/design-plan"
import { partnerEstimateRequestsQueryKeys } from "./partner-estimate-requests"

/** The board waits for the plan so nothing moves later, but never longer than this. */
const GIVE_UP_AFTER_MS = 8000

/**
 * GET /partners/designs/:id/plan — the steps to make this design, worked out by
 * the server. An older server, or one that fails, gives no plan: `plan` is null
 * and the board shows without it.
 *
 * Under the requests' own key, so accepting, cancelling or deciding reads it again.
 */
export const usePartnerDesignPlan = (designId: string, materialId: string | null, enabled = true) => {
  const { data, ...rest } = useQuery<unknown, FetchError>({
    queryKey: partnerEstimateRequestsQueryKeys.list({ design_id: designId, plan: true, material_id: materialId }),
    enabled: enabled && !!designId,
    retry: false,
    // Another fabric changes the words, never takes the list away.
    placeholderData: keepPreviousData,
    queryFn: () =>
      sdk.client.fetch(`/partners/designs/${designId}/plan`, {
        method: "GET",
        query: materialId ? { material_id: materialId } : {},
        signal: AbortSignal.timeout(GIVE_UP_AFTER_MS),
      }),
  })
  return { plan: readPlan(data), ...rest }
}
