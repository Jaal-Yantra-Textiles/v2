/** GET /link/production/status — every job the instance sent over the link and where it stands (read by the instance's sync). */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { linkProductionStatus } from "../../../../lib/jyt-link-production"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const limit = Number((req.query as any)?.limit) || undefined
  res.json(await linkProductionStatus(req.scope, linkCaller(req), { limit }))
}
