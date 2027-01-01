import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { accessChanges } from "../../../../lib/access/read"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = req.query as Record<string, string | undefined>
  res.json(await accessChanges(req.scope, { limit: Number(q.limit), offset: Number(q.offset) }))
}
