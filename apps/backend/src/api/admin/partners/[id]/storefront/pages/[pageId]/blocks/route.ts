import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { adminPartnerPage, pageSummary } from "../../helpers"

/**
 * GET /admin/partners/:id/storefront/pages/:pageId/blocks
 * Every block of one page of this partner's website, in the order it is drawn.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { page } = await adminPartnerPage(req.params.id, req.params.pageId, req.scope)
  const blocks = [...(page.blocks ?? [])].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
  res.json({ page: pageSummary(page), blocks, count: blocks.length })
}
