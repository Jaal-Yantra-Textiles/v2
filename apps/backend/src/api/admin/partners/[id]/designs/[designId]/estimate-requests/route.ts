/**
 * @route GET  /admin/partners/:id/designs/:designId/estimate-requests — a
 *   producer's requests to makers on one of their own designs, as they see them.
 * @route POST /admin/partners/:id/designs/:designId/estimate-requests — JYT
 *   staff send one for the producer. The producer's own rules all apply (their
 *   plan, their design, makers who take outside work). The row records who sent
 *   it, and the producer is told.
 * @scope admin
 */
import { AuthenticatedMedusaRequest, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { createPartnerNotification } from "../../../../../../../lib/notifications/create-partner-notification"
import { askedFabricMode } from "../../../../../../../modules/design_inquiry/lib/fabric-options"
import { listEstimateRequests } from "../../../../../../../lib/producer-estimate-requests"
import { createEstimateRequestWorkflow } from "../../../../../../../workflows/design-inquiries/create-estimate-request"
import type { PartnerCreateEstimateRequestReq } from "../../../../../../partners/designs/[designId]/estimate-requests/validators"

/** The design, only when this partner owns it. */
async function partnersDesign(req: MedusaRequest): Promise<{ id: string; name: string | null }> {
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "design",
    filters: { id: req.params.designId, owner_partner_id: req.params.id },
    fields: ["id", "name"],
  })
  if (!data?.[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This partner owns no such design")
  return data[0]
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const design = await partnersDesign(req)
  const estimate_requests = await listEstimateRequests(req.scope, design.id, req.params.id)
  res.json({ estimate_requests, count: estimate_requests.length })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerCreateEstimateRequestReq>, res: MedusaResponse) => {
  const design = await partnersDesign(req)
  const partnerId = req.params.id
  const body = req.validatedBody
  const { result } = await createEstimateRequestWorkflow(req.scope).run({
    input: {
      producer_partner_id: partnerId,
      design_id: design.id,
      design_name: design.name ?? "a design",
      maker_ids: body.maker_ids,
      facets: body.facets,
      note: body.note ?? null,
      reference_media_ids: body.reference_media_ids ?? null,
      after_inquiry_id: body.after_request_id ?? null,
      purpose: body.purpose ?? "production",
      full_quantity: body.full_quantity ?? null,
      // What the producer asked for: staff pass it on when sending, and cannot switch it afterwards.
      jyt_inspection: body.jyt_inspection ?? null,
      fabric_mode: askedFabricMode(body),
      sent_by_user_id: req.auth_context.actor_id,
    },
  })
  const makers = body.maker_ids.length
  await createPartnerNotification(req.scope, {
    partner_id: partnerId,
    title: "JYT asked for prices for you",
    description: `${design.name ?? "Your design"}: sent to ${makers} ${makers === 1 ? "maker" : "makers"}. Their prices show on the design.`,
    url: `/designs/${design.id}`,
    resource_type: "design_inquiry",
    resource_id: result.inquiry.id,
    trigger_type: "estimate_request_sent_by_staff",
    idempotency_key: `estimate_request_sent_by_staff:${result.inquiry.id}`,
  }).catch(() => null)
  const [estimate_request] = await listEstimateRequests(req.scope, design.id, partnerId, [result.inquiry.id])
  res.status(201).json({ estimate_request, notifications: result.notifications })
}
