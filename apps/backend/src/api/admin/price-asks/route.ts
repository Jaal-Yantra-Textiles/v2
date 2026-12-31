import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listAsks } from "../../../lib/price-asks/staff"

const text = (v: unknown) => (typeof v === "string" && v ? v : undefined)
const int = (v: unknown, fallback: number, max: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && v !== "" ? Math.min(n, max) : fallback
}

/**
 * GET /admin/price-asks?quote_id=|enquiry_id=|status=open
 *
 * The prices buyers asked JYT for (#2984), newest first, with the gap to what
 * they were quoted. 🔴 For JYT staff only: never repeat any of it to a partner.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const take = int(req.query.limit, 20, 100)
  const skip = int(req.query.offset, 0, 100_000)
  const out = await listAsks(
    req.scope,
    { quote_id: text(req.query.quote_id), enquiry_id: text(req.query.enquiry_id), status: text(req.query.status) },
    { take, skip }
  )
  res.json({ ...out, limit: take, offset: skip })
}
