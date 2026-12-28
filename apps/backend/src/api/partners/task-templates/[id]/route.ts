/**
 * @route GET    /partners/task-templates/:id — one template (JYT's or theirs).
 * @route POST   /partners/task-templates/:id — edit one of their own.
 * @route DELETE /partners/task-templates/:id — delete one of their own.
 * @scope partner — JYT's templates are read-only; another partner's are "not found".
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { requirePartnerId } from "../helpers"
import {
  deletePartnerTemplate,
  retrievePartnerTemplate,
  updatePartnerTemplate,
  viewTemplate,
} from "../../../../lib/partner-task-templates"
import type { PartnerUpdateTaskTemplateReq } from "../validators"

type Req<B = unknown> = AuthenticatedMedusaRequest<B> & { params: { id: string } }

export const GET = async (req: Req, res: MedusaResponse) => {
  const partnerId = await requirePartnerId(req)
  const row = await retrievePartnerTemplate(req.scope, partnerId, req.params.id)
  res.json({ task_template: viewTemplate(row, partnerId) })
}

export const POST = async (req: Req<PartnerUpdateTaskTemplateReq>, res: MedusaResponse) => {
  const partnerId = await requirePartnerId(req)
  const row = await updatePartnerTemplate(req.scope, partnerId, req.params.id, req.validatedBody as any)
  res.json({ task_template: viewTemplate(row, partnerId) })
}

export const DELETE = async (req: Req, res: MedusaResponse) => {
  const partnerId = await requirePartnerId(req)
  res.json(await deletePartnerTemplate(req.scope, partnerId, req.params.id))
}
