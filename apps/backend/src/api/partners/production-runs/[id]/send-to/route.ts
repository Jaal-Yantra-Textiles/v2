/**
 * @route GET|POST /partners/production-runs/:id/send-to — the producer says where the maker sends the finished pieces
 * @scope partner (the PRODUCER of the run: the partner who hired the maker)
 *
 * The shared producer ↔ maker flow had no step for the finished goods to
 * reach the producer: only JYT staff could set a run's destination. The
 * producer may now point the maker's run at one of THEIR OWN warehouses (or
 * clear it). The maker's transfer then goes there (a different destination is
 * refused, as with a staff-set one), and the producer confirms receipt with
 * `POST /partners/production-runs/:id/transfers/:transferId/receive`.
 *
 * Body: { location_id: string } to set, { location_id: null } to clear.
 * Success: 200 -> { production_run_id, send_to_kind, send_to_location_id, changed }
 * A run that is not theirs reads as 404; a location that is not theirs is 400.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { partnerOwnLocations, retrieveRunForProducer, type PartnerOwnLocation } from "../../../../../lib/producer-run-access"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import { planSendToWrite, runSendToTarget } from "../../../../../workflows/production-runs/lib/run-send-to"

const SendToSchema = z.object({ location_id: z.string().min(1).nullable() })

const view = (run: any, locations: PartnerOwnLocation[]) => ({
  production_run_id: run.id as string,
  send_to_kind: (run.send_to_kind ?? null) as string | null,
  send_to_location_id: (run.send_to_location_id ?? null) as string | null,
  your_location_ids: locations.map((l) => l.id),
  // The names, so a screen can offer them without a second read (a dedicated
  // store's own location list has different ids).
  your_locations: locations,
})

export const GET = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const run = await retrieveRunForProducer(req.scope, req.params.id, partnerId)
  res.json(view(run, await partnerOwnLocations(req.scope, partnerId)))
}

export const POST = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const parsed = SendToSchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  const run = await retrieveRunForProducer(req.scope, req.params.id, partnerId)
  if (run.status === "cancelled") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This job is cancelled.")
  }
  // A customer delivery or a JYT warehouse is set by JYT; the producer only points at their own warehouse.
  if (run.send_to_kind === "customer") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "JYT set these pieces to go to a customer. Ask JYT to change it.")
  }
  const mine = await partnerOwnLocations(req.scope, partnerId)
  const locationId = parsed.data.location_id
  if (locationId && !mine.some((l) => l.id === locationId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Choose one of your own warehouses.")
  }
  const columns = planSendToWrite(locationId ? { kind: "location", location_id: locationId } : { kind: null }, run)
  const changed = JSON.stringify(runSendToTarget(run)) !== JSON.stringify(runSendToTarget(columns))
  if (changed) {
    const runs: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
    await runs.updateProductionRuns({ id: run.id, ...columns })
  }
  res.json({ ...view({ ...run, ...columns }, mine), changed })
}
