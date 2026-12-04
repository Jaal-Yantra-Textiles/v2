/**
 * @route POST /partners/designs/:designId/estimate-requests — #2753 S2c: a
 *   producer asks 1..5 makers to price their design.
 * @route GET  /partners/designs/:designId/estimate-requests — the producer's
 *   requests for this design, each maker's answer side by side.
 * @scope partner (design OWNER; producer plan enforced in the workflow)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { DESIGN_INQUIRY_MODULE } from "../../../../../modules/design_inquiry"
import { estimateState } from "../../../../../modules/design_inquiry/lib/estimate"
import { createEstimateRequestWorkflow } from "../../../../../workflows/design-inquiries/create-estimate-request"
import { assertPartnerOwnsDesign } from "../../helpers"
import type { PartnerCreateEstimateRequestReq } from "./validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCreateEstimateRequestReq> & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const body = req.validatedBody

  const { result } = await createEstimateRequestWorkflow(req.scope).run({
    input: {
      producer_partner_id: partner.id,
      design_id: design.id,
      design_name: design.name ?? "your design",
      maker_ids: body.maker_ids,
      facets: body.facets,
      note: body.note ?? null,
      reference_media_ids: body.reference_media_ids ?? null,
    },
  })

  const [request] = await listEstimateRequests(req.scope, design.id, partner.id, [result.inquiry.id])
  res.status(201).json({ estimate_request: request, notifications: result.notifications })
}

export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const estimate_requests = await listEstimateRequests(req.scope, design.id, partner.id)
  res.json({ estimate_requests, count: estimate_requests.length })
}

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))

/**
 * Only the producer's OWN estimate requests for this design — never an admin
 * sourcing round on the same design, and never another producer's.
 */
async function listEstimateRequests(scope: any, designId: string, producerId: string, ids?: string[]) {
  const service: any = scope.resolve(DESIGN_INQUIRY_MODULE)
  const inquiries: any[] = await service.listDesignInquiries(
    {
      design_id: designId,
      kind: "estimate",
      requested_by_partner_id: producerId,
      ...(ids ? { id: ids } : {}),
    },
    { relations: ["responses"], order: { created_at: "DESC" }, take: 100 }
  )
  const makerIds = Array.from(new Set(inquiries.flatMap((i) => (i.responses ?? []).map((r: any) => r.partner_id))))
  const names = new Map<string, string>()
  if (makerIds.length) {
    const query = scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({ entity: "partner", fields: ["id", "name"], filters: { id: makerIds } })
    for (const p of data as any[]) names.set(p.id, p.name)
  }
  const now = new Date()
  return inquiries.map((i) => ({
    id: i.id,
    status: i.status,
    facets: i.facets,
    note: i.brief_note ?? null,
    reference_media_ids: i.reference_media_ids ?? [],
    created_at: i.created_at,
    estimates: (i.responses ?? []).map((r: any) => ({
      response_id: r.id,
      maker: { id: r.partner_id, name: names.get(r.partner_id) ?? null },
      state: estimateState(r, now),
      verdict: r.verdict ?? null,
      quantity: r.quantity ?? null,
      unit: r.unit ?? null,
      unit_price: n(r.unit_price),
      setup_fee: n(r.setup_fee),
      total: n(r.indicative_price),
      currency_code: r.currency_code ?? "inr",
      lead_time_days: r.lead_time_days ?? null,
      notes: r.notes ?? null,
      firm_until: r.firm_until ?? null,
      submitted_at: r.submitted_at ?? null,
      /** What the maker's card said; differs from the estimate when they edited it. */
      from_rate_card: r.prefill ?? null,
    })),
  }))
}
