/**
 * GET /partners/me/instance/status: "Settings → Dedicated server", answered by
 * JYT so it works while the server itself is down. Always the caller's own:
 * the partner comes from the sign-in and there is nothing to pass.
 */
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { dedicatedServerStatus } from "../../../../../lib/dedicated-server-status"
import { isStoreInstance } from "../../../../../lib/instance-profile"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Unauthorized")
  if (isStoreInstance()) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Not found")
  res.setHeader("cache-control", "no-store")
  res.json(await dedicatedServerStatus(req.scope, partnerId))
}
