/**
 * @route GET  /partners/task-templates — the steps a partner can give a run:
 *   JYT's templates plus their own, never another partner's.
 * @route POST /partners/task-templates — make one of their own.
 * @scope partner
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { requirePartnerId } from "./helpers"
import { createPartnerTemplate, listPartnerTemplates, viewTemplate } from "../../../lib/partner-task-templates"
import type { PartnerCreateTaskTemplateReq } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = await requirePartnerId(req)
  const task_templates = await listPartnerTemplates(req.scope, partnerId)
  res.json({ task_templates, count: task_templates.length })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerCreateTaskTemplateReq>, res: MedusaResponse) => {
  const partnerId = await requirePartnerId(req)
  const row = await createPartnerTemplate(req.scope, partnerId, req.validatedBody as any)
  res.status(201).json({ task_template: viewTemplate(row, partnerId) })
}
