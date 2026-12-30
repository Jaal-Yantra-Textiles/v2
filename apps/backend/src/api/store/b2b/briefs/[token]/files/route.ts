import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { storeBuyerFile } from "../../../../../../lib/buyer-files"
import { PARTNER_QUOTE_MODULE } from "../../../../../../modules/partner-quote"
import {
  BRIEF_FILE_MAX_COUNT,
  BRIEF_FILE_TYPES,
} from "../../../../../../modules/partner-quote/lib/brief-answers"
import { buildBriefView } from "../../../../../../modules/partner-quote/lib/brief-view"
import { assertQuoteVisibleToCaller } from "../../../../../../modules/partner-quote/lib/quote-tenant-guard"
import { hashQuoteToken } from "../../../../../../modules/partner-quote/lib/token"

/**
 * #2608 — the buyer uploads artwork to a brief's `file` question.
 *
 * Only through a live, editable brief link and the lead store's key (same
 * guard as the page). Images and PDF only, 10 MB, 10 files per question. The
 * file goes to our file store (S3 on prod) and its URL is appended to the
 * answer HERE: the answers route can only remove files, never add a URL.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const service: any = req.scope.resolve(PARTNER_QUOTE_MODULE)
  const token = String(req.params.token || "")
  if (!token) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brief not found")
  const [brief] = await service.listPartnerQuoteBriefs({ token_hash: hashQuoteToken(token) })
  if (!brief) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Brief not found")
  await assertQuoteVisibleToCaller(req, brief)

  const expired = brief.expires_at && new Date(brief.expires_at).getTime() <= Date.now()
  if (expired || !["open", "submitted"].includes(brief.status)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This brief can no longer be changed.")
  }

  const body = req.validatedBody as { question_key: string; name: string; type: string; content_base64: string }
  const [q] = await service.listPartnerQuoteBriefQuestions({ brief_id: brief.id, key: body.question_key })
  if (!q || q.kind !== "file") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "That question doesn't take files.")
  }
  const current: any[] = Array.isArray(q.answer) ? q.answer : []
  if (current.length >= BRIEF_FILE_MAX_COUNT) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Up to ${BRIEF_FILE_MAX_COUNT} files per question.`)
  }

  const file = await storeBuyerFile(req.scope, {
    folder: `briefs/${brief.id}`,
    name: body.name,
    type: body.type,
    content_base64: body.content_base64,
    types: BRIEF_FILE_TYPES,
    allowed: "an image (JPG, PNG, WebP, GIF, SVG) or a PDF",
  })

  await service.updatePartnerQuoteBriefQuestions({
    id: q.id,
    answer: [...current, file],
    answered_at: new Date(),
  })

  const country = typeof req.query.country === "string" ? req.query.country : null
  const view = await buildBriefView(req.scope, brief.id, { audience: "buyer", country })
  res.status(201).json({ brief: { ...view, link_state: "live", editable: true } })
}
