/**
 * @route POST /admin/material-earmarks/:id/release — give earmarked stock back (#2990)
 * @scope admin
 *
 * The hold goes and the earmark is closed. Refused while a producer's line
 * still draws on it.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { releaseMaterialEarmark } from "../../../../../lib/jyt-materials"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const earmark = await releaseMaterialEarmark(req.scope, req.params.id, (req as any).auth_context?.actor_id ?? null)
  res.json({ earmark })
}
