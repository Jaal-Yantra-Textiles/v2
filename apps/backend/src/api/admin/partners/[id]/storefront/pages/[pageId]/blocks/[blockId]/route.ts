import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { replaceTextInContent } from "../../../../../../../../../lib/website-blocks/replace-text"
import { updateBlockWorkflow } from "../../../../../../../../../workflows/website/page-blocks/update-block"
import { triggerStorefrontRevalidate } from "../../../../../../../../partners/storefront/helpers"
import { adminPartnerBlock, pageSummary } from "../../../helpers"
import type { AdminUpdatePageBlockBody } from "../../../validators"

/** GET /admin/partners/:id/storefront/pages/:pageId/blocks/:blockId */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { page, block } = await adminPartnerBlock(req.params.id, req.params.pageId, req.params.blockId, req.scope)
  res.json({ page: pageSummary(page), block })
}

/**
 * PUT /admin/partners/:id/storefront/pages/:pageId/blocks/:blockId
 *
 * Staff correct a page of a partner's website: the twin of the partner's own
 * block edit. `replace_text` changes named words and leaves the rest of the
 * block (its pictures, videos and other paragraphs) as it is. On a published
 * page the change is live at once; `revalidation` says whether shoppers see it.
 */
export const PUT = async (req: AuthenticatedMedusaRequest<AdminUpdatePageBlockBody>, res: MedusaResponse) => {
  const { id, pageId, blockId } = req.params
  const { website, page, block } = await adminPartnerBlock(id, pageId, blockId, req.scope)
  const { replace_text, ...change } = req.validatedBody

  const { result } = await updateBlockWorkflow(req.scope).run({
    input: {
      ...change,
      ...(replace_text ? { content: replaceTextInContent(block.content ?? {}, replace_text) } : {}),
      block_id: blockId,
    },
  })

  const revalidation = await triggerStorefrontRevalidate(website, { paths: ["/"] })
  res.json({ page: pageSummary(page), block: result, revalidation })
}
