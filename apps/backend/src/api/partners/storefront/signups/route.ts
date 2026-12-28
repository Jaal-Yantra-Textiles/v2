import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listSignups, signupFiltersOf, signupsCsv } from "../../../../lib/website-signups"
import { getPartnerWebsite } from "../helpers"

const CSV_MAX_ROWS = 5000

/**
 * GET /partners/storefront/signups?status=&interest=&q=&limit=&offset=&format=csv
 *
 * Who left their email on this partner's store, newest first. Only this
 * partner's website is ever read. `format=csv` returns the same fields as a
 * file (up to 5,000 rows) for a mailing tool or a sheet.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { website } = await getPartnerWebsite(req.auth_context, req.scope)
  const q = req.query as Record<string, unknown>
  const filters = signupFiltersOf(q)

  if (q.format === "csv") {
    const { signups } = await listSignups(req.scope, website.id, filters, {
      limit: CSV_MAX_ROWS,
      offset: 0,
    })
    res.setHeader("Content-Type", "text/csv; charset=utf-8")
    res.setHeader("Content-Disposition", 'attachment; filename="store-signups.csv"')
    return res.status(200).send(signupsCsv(signups))
  }

  const limit = Math.min(Math.max(parseInt(String(q.limit ?? 50), 10) || 50, 1), 200)
  const offset = Math.max(parseInt(String(q.offset ?? 0), 10) || 0, 0)
  const { signups, count } = await listSignups(req.scope, website.id, filters, { limit, offset })
  res.json({ signups, count, limit, offset })
}
