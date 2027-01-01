import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { accessTeam } from "../../../../lib/access/read"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await accessTeam(req.scope))
}
