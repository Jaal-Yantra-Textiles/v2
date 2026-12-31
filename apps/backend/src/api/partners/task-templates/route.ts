/**
 * @route GET  /partners/task-templates — the steps a partner can give a run:
 *   JYT's templates plus their own, never another partner's. With
 *   `?technique=` also `default_ids`: the steps a run of that technique gets
 *   when nobody picks any, in order.
 * @route POST /partners/task-templates — make one of their own.
 * @scope partner
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { requirePartnerId } from "./helpers"
import {
  createPartnerTemplate,
  defaultTemplatesFor,
  listPartnerTemplates,
  viewTemplate,
} from "../../../lib/partner-task-templates"
import { runStepKindForTechnique } from "../../../lib/production-run-steps"
import type { PartnerCreateTaskTemplateReq } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = await requirePartnerId(req)
  const task_templates = await listPartnerTemplates(req.scope, partnerId)
  const technique = typeof req.query?.technique === "string" ? req.query.technique : null
  const defaults =
    technique === null ? null : await defaultTemplatesFor(req.scope, runStepKindForTechnique(technique))
  res.json({
    task_templates,
    count: task_templates.length,
    ...(defaults ? { default_ids: defaults.map((d) => d.id) } : {}),
  })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerCreateTaskTemplateReq>, res: MedusaResponse) => {
  const partnerId = await requirePartnerId(req)
  const row = await createPartnerTemplate(req.scope, partnerId, req.validatedBody as any)
  res.status(201).json({ task_template: viewTemplate(row, partnerId) })
}
