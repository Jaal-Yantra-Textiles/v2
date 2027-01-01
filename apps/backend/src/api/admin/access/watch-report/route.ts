import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { accessWatchReport } from "../../../../lib/access/read"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const q = req.query as Record<string, string | undefined>
  res.json(await accessWatchReport(req.scope, { days: Number(q.days), subject_id: q.subject_id }))
}
