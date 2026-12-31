import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listShawlsToReview } from "../../../lib/gst/handmade-shawls"

const int = (v: unknown, fallback: number, max: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && v !== "" ? Math.min(n, max) : fallback
}

/** GET /admin/handmade-shawls — shawl-like products taxed at 18% because nobody has marked them handmade. Reads only. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const take = int(req.query.limit, 20, 200)
  const skip = int(req.query.offset, 0, 100_000)
  res.json({ ...(await listShawlsToReview(req.scope, { take, skip })), limit: take, offset: skip })
}
