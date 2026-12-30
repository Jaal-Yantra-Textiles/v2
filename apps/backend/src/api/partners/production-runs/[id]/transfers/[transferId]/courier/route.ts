/**
 * @route POST /partners/production-runs/:id/transfers/:transferId/courier — the maker's own courier and tracking number
 * @scope partner (the run's MAKER)
 *
 * Adds or corrects them until the pieces are counted in. A parcel booked
 * through JYT is refused. Nothing is booked, charged or followed.
 *
 * Body: { carrier_name, tracking_number, tracking_link? (https) }
 * Success: 200 -> { parcel }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { type OwnCourier, setMakerCourier } from "../../../../../../../lib/own-courier"
import { readRunParcels } from "../../../../../../../lib/producer-parcels"

export const POST = async (
  req: AuthenticatedMedusaRequest<OwnCourier> & { params: { id: string; transferId: string } },
  res: MedusaResponse
) => {
  await setMakerCourier(req.scope, {
    run_id: req.params.id,
    transfer_id: req.params.transferId,
    maker_partner_id: req.auth_context.actor_id,
    courier: req.validatedBody,
  })
  const parcels = (await readRunParcels(req.scope, [req.params.id], [])).get(req.params.id) ?? []
  res.json({ parcel: parcels.find((p) => p.transfer_id === req.params.transferId) ?? null })
}
