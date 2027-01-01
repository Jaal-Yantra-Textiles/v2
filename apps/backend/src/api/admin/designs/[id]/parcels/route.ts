/**
 * @route GET /admin/designs/:id/parcels — every parcel of this design: courier, number, link and where it is
 * @scope admin. Reads only; asks no courier.
 *
 * The same reading the design's producer has on their Activity list.
 * Success: 200 -> { parcels: DesignParcel[] }
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readDesignParcels } from "../../../../../lib/design-parcels"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const parcels = await readDesignParcels(req.scope, req.params.id)
  if (!parcels) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Design not found")
  res.json({ parcels })
}
