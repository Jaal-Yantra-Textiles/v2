/**
 * #2753 S2a — correct or remove one of your own capability samples.
 *
 * Lives under `/samples/:id`, not `/:id`: a dynamic segment beside the
 * existing `/capabilities/uploads` folder could swallow the upload route.
 *
 * 🔴 Looked up THROUGH the caller (id + partner_id), so another partner's
 * sample 404s. The id is kept on edit so briefs/quotes citing it as evidence
 * still point at it; `technique_slug` is recomputed, never taken from the body.
 * Delete leaves the photographs alone — the media module owns them.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_CAPABILITY_MODULE } from "../../../../../modules/partner_capability"
import { normalizeCapabilityActions } from "../../../../../modules/partner_capability/lib/actions"
import { sampleTechniqueSlug } from "../../../../../modules/partner_capability/lib/techniques"
import { attachCapabilityMedia } from "../../../../../workflows/partner/capability-media"
import { deletePartnerCapabilityWorkflow } from "../../../../../workflows/partner/delete-partner-capability"
import { requirePartner } from "../../require-partner"
import type { PartnerUpdateCapabilitySampleReq } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerUpdateCapabilitySampleReq>,
  res: MedusaResponse
) => {
  const partner = await requirePartner(req)
  const { sampleId } = req.params
  const service: any = req.scope.resolve(PARTNER_CAPABILITY_MODULE)
  const [current] = await service.listPartnerCapabilitySamples({ id: sampleId, partner_id: partner.id })
  if (!current) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Sample ${sampleId} not found`)
  }

  const body = req.validatedBody as PartnerUpdateCapabilitySampleReq
  const patch: Record<string, unknown> = { id: sampleId }
  for (const key of ["title", "technique", "material", "product_type", "notes", "captured_at"] as const) {
    if (body[key] !== undefined) patch[key] = body[key]
  }
  if (body.media_file_ids !== undefined) {
    patch.media_file_ids = body.media_file_ids?.length ? body.media_file_ids : null
  }
  if (body.actions !== undefined) {
    const actions = normalizeCapabilityActions(body.actions ?? [])
    patch.actions = actions.length ? actions : null
  }
  const technique = patch.technique !== undefined ? patch.technique : current.technique
  const actions = patch.actions !== undefined ? patch.actions : current.actions
  patch.technique_slug = sampleTechniqueSlug(technique as string | null, actions as string[] | null)

  const updated = await service.updatePartnerCapabilitySamples(patch)
  const [sample] = await attachCapabilityMedia(req.scope, [updated])
  res.json({ sample: sample ?? updated })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const { result } = await deletePartnerCapabilityWorkflow(req.scope).run({
    input: { partner_id: partner.id, sample_id: req.params.sampleId },
  })
  res.json(result ?? { id: req.params.sampleId, deleted: true })
}
