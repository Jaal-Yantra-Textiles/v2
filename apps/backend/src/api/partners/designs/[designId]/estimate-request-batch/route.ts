/**
 * @route POST /partners/designs/:designId/estimate-request-batch — #2947: a
 *   producer sends several STAGES of one design together (stitching to one
 *   maker, then embroidery to another), from one form.
 * @scope partner (design OWNER; producer plan enforced per stage)
 *
 * Each stage is created by the SAME workflow as a single request
 * (`POST …/estimate-requests`), one after the other, so a stage made here is
 * indistinguishable from one made alone. The only thing this route adds is the
 * wiring between them: a stage may come after an earlier stage of this same
 * send (`after_stage`), which has no id until it is created.
 *
 * Makers are messaged as each stage is created, and a message cannot be taken
 * back. So every stage's rules are checked BEFORE the first one is created. If
 * a later stage still fails after that, the stages already sent stay sent and
 * the response names the ones that were not (`not_sent`), instead of an error
 * that would read as "nothing happened".
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  assertEstimateRequestAllowed,
  createEstimateRequestWorkflow,
} from "../../../../../workflows/design-inquiries/create-estimate-request"
import { assertPartnerOwnsDesign } from "../../helpers"
import { askedFabricMode } from "../../../../../modules/design_inquiry/lib/fabric-options"
import { listEstimateRequests } from "../../../../../lib/producer-estimate-requests"
import type { PartnerCreateEstimateRequestBatchReq } from "../estimate-requests/validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCreateEstimateRequestBatchReq> & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const { stages } = req.validatedBody

  // Every stage's rules first: nobody is messaged unless all of them pass.
  // (`after_stage` was checked by the validator; it has no id to check yet.)
  for (const stage of stages) {
    await assertEstimateRequestAllowed(req.scope, {
      producer_partner_id: partner.id,
      design_id: design.id,
      maker_ids: stage.maker_ids,
      reference_media_ids: stage.reference_media_ids ?? null,
      after_inquiry_id: stage.after_request_id ?? null,
      facets: stage.facets,
      purpose: stage.purpose ?? "production",
      full_quantity: stage.full_quantity ?? null,
      jyt_inspection: stage.jyt_inspection ?? null,
      fabric_mode: askedFabricMode(stage),
      instead_of_response_id: stage.instead_of_response_id ?? null,
    })
  }

  const createdIds: (string | null)[] = []
  const notifications: unknown[] = []
  const notSent: { stage: number; message: string }[] = []

  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i]
    const earlier = stage.after_stage != null ? createdIds[stage.after_stage] : stage.after_request_id ?? null
    if (stage.after_stage != null && !earlier) {
      createdIds.push(null)
      notSent.push({ stage: i, message: "Not sent: the stage it comes after was not sent" })
      continue
    }
    try {
      const { result } = await createEstimateRequestWorkflow(req.scope).run({
        input: {
          producer_partner_id: partner.id,
          design_id: design.id,
          design_name: design.name ?? "your design",
          maker_ids: stage.maker_ids,
          facets: stage.facets,
          note: stage.note ?? null,
          reference_media_ids: stage.reference_media_ids ?? null,
          after_inquiry_id: earlier,
          purpose: stage.purpose ?? "production",
          full_quantity: stage.full_quantity ?? null,
          jyt_inspection: stage.jyt_inspection ?? null,
          fabric_mode: askedFabricMode(stage),
          instead_of_response_id: stage.instead_of_response_id ?? null,
        },
      })
      createdIds.push(result.inquiry.id)
      notifications.push(result.notifications)
    } catch (e: any) {
      // Nothing sent yet: a plain error is the truth.
      if (!createdIds.some(Boolean)) throw e
      createdIds.push(null)
      notSent.push({ stage: i, message: e?.message ?? "Could not send this stage" })
    }
  }

  const ids = createdIds.filter((id): id is string => !!id)
  const rows = await listEstimateRequests(req.scope, design.id, partner.id, ids)
  const byId = new Map(rows.map((r) => [r.id, r]))
  // In the order the stages were given, not the list's newest-first.
  const estimate_requests = ids.map((id) => byId.get(id)).filter(Boolean)

  res.status(201).json({
    estimate_requests,
    count: estimate_requests.length,
    not_sent: notSent,
    notifications,
  })
}
