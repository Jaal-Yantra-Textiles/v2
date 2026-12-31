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
 * Success: 200 -> { production_run_id, send_to_kind, send_to_location_id, set_by, changed }
 * A run that is not theirs reads as 404; a location that is not theirs is 400.
 * A place JYT set is refused: the producer asks JYT to change it.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { partnerOwnLocations, retrieveRunForProducer, type PartnerOwnLocation } from "../../../../../lib/producer-run-access"
import { setProducerSendTo } from "../../../../../lib/producer-send-to"
import { sendToSetBy } from "../../../../../workflows/production-runs/lib/run-send-to"

const SendToSchema = z.object({ location_id: z.string().min(1).nullable() })

const view = (run: any, locations: PartnerOwnLocation[]) => ({
  production_run_id: run.id as string,
  send_to_kind: (run.send_to_kind ?? null) as string | null,
  send_to_location_id: (run.send_to_location_id ?? null) as string | null,
  /** "jyt": the producer cannot change it, they ask JYT. */
  set_by: sendToSetBy(run, locations.map((l) => l.id)),
  /** Their only warehouse, filled in when the job started. They may change it. */
  by_default: run.send_to_set_by === "default",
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
  const set = await setProducerSendTo(req.scope, run, partnerId, parsed.data.location_id)
  res.json({ ...view(set.run, set.mine), changed: set.changed })
}
