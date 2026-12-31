/** GET /admin/partners/:id/dedicated-server: staff see exactly what the partner sees. */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { dedicatedServerStatus } from "../../../../../lib/dedicated-server-status"
import { requirePartner } from "../../../../../lib/require-partner"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  await requirePartner(req.scope, partnerId)
  res.json(await dedicatedServerStatus(req.scope, partnerId))
}
