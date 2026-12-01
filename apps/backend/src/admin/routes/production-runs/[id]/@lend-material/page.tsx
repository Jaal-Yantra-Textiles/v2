import { Heading, Skeleton } from "@medusajs/ui"
import { useParams } from "react-router-dom"

import { RouteDrawer } from "../../../../components/modal/route-drawer/route-drawer"
import { LendMaterialForm } from "../../../../components/production-runs/lend-material-form"
import { useMaterialLoans } from "../../../../hooks/api/material-loans"

/**
 * /production-runs/:id/lend-material — send material we own to the run's
 * partner for this run (#2719), opened from the run page's "Material on loan"
 * section like the run's other drawers (edit, cost, dispatch).
 */
export default function LendMaterialPage() {
  const { id } = useParams()
  // Same query the section uses, so the suggested destination is already cached.
  const { suggested_to_location_id, isLoading } = useMaterialLoans(id || "", {
    enabled: !!id,
  })

  return (
    <RouteDrawer>
      <RouteDrawer.Header>
        <RouteDrawer.Title asChild>
          <Heading>Lend material to this run</Heading>
        </RouteDrawer.Title>
        <RouteDrawer.Description className="txt-small text-ui-fg-subtle">
          Set aside for this run once counted in; the leftover comes back.
        </RouteDrawer.Description>
      </RouteDrawer.Header>
      {isLoading || !id ? (
        <div className="flex flex-1 flex-col gap-y-6 overflow-y-auto px-6 py-6">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : (
        <LendMaterialForm runId={id} suggestedToLocationId={suggested_to_location_id ?? null} />
      )}
    </RouteDrawer>
  )
}
