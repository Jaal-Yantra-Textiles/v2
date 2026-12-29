/** POST /link/server: a dedicated server says which build it runs and how its link job went. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../lib/jyt-link"
import { recordServerReport, type ServerReport } from "../../../lib/jyt-link-server"

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await recordServerReport(req.scope, linkCaller(req), req.validatedBody as ServerReport))
}
