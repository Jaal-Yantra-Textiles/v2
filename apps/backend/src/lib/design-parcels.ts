import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import type { PlanStep } from "./design-plan"
import { readDesignPlan } from "./read-design-plan"

/** One parcel of a design, as staff read it on the design's page. */
export type DesignParcel = {
  step_id: string
  phase: string
  /** Which box: fabric to the maker, the sample, pieces between makers, finished pieces. */
  step: string
  step_state: string
  carrier: string | null
  tracking_number: string | null
  tracking_url: string | null
  state: string
  tracking_available: boolean
  waiting_for_jyt: boolean
  sent_at: string | null
  arrived_at: string | null
}

/** PURE: the parcels in a design's plan, in the plan's order. One row per step that has a box. */
export function planParcels(plan: { phases: Array<{ key: string; steps: PlanStep[] }> } | null | undefined): DesignParcel[] {
  return (plan?.phases ?? []).flatMap((phase) =>
    phase.steps
      .filter((s) => !!s.parcel)
      .map((s) => ({
        step_id: s.id,
        phase: phase.key,
        step: s.key,
        step_state: s.state,
        carrier: s.parcel!.carrier,
        tracking_number: s.parcel!.tracking_number,
        tracking_url: s.parcel!.tracking_url,
        state: s.parcel!.state,
        tracking_available: s.parcel!.tracking_available,
        waiting_for_jyt: s.parcel!.waiting_for_jyt,
        sent_at: s.started_at,
        arrived_at: s.done_at,
      }))
  )
}

/**
 * The parcels of one design for staff: the same plan its producer reads, so
 * both sides say the same about a box. A design with no producer (JYT's own)
 * has no plan, and so no parcels here. Reads only.
 */
export async function readDesignParcels(container: any, designId: string): Promise<DesignParcel[] | null> {
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "design",
    fields: ["id", "owner_partner_id", "created_at", "media_files"],
    filters: { id: designId },
  })
  const design = data?.[0]
  if (!design) return null
  if (!design.owner_partner_id) return []
  return planParcels(await readDesignPlan(container, { design, producer_partner_id: design.owner_partner_id, query: {} }))
}
