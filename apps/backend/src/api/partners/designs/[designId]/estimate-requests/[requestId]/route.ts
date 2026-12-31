/**
 * @route POST /partners/designs/:designId/estimate-requests/:requestId
 *   — #2947: the producer fills in what a sent estimate request left out (the
 *   look, material, size, finishes, a note, this design's photos).
 * @scope partner (design OWNER)
 *
 * Refused once any maker has sent a price: that price answered the ask as it
 * stood. The technique and the number of pieces never change here.
 * Each maker asked gets one in-app notice (no WhatsApp) that the ask changed.
 *
 * Success: 200 -> { request: { id, facets, note, reference_media_ids }, notified }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { createPartnerNotification } from "../../../../../../lib/notifications/create-partner-notification"
import { estimateRequestLockKey } from "../../../../../../lib/sample-stage"
import { DESIGN_INQUIRY_MODULE } from "../../../../../../modules/design_inquiry"
import {
  amendBlockReason,
  amendedFacets,
  patchIsEmpty,
} from "../../../../../../modules/design_inquiry/lib/estimate-amend"
import { sizesProblem } from "../../../../../../modules/design_inquiry/lib/request-details"
import { facetsFromDesign } from "../../../../../../workflows/design-inquiries/create-estimate-request"
import { assertPartnerOwnsDesign } from "../../../helpers"
import type { PartnerAmendEstimateRequestReq } from "../validators"

async function amend(
  container: any,
  input: { request_id: string; design_id: string; partner_id: string; patch: PartnerAmendEstimateRequestReq }
): Promise<{ inquiry: any; responses: any[] }> {
  const { patch } = input
  const service: any = container.resolve(DESIGN_INQUIRY_MODULE)
  const [inquiry]: any[] = await service.listDesignInquiries(
    { id: input.request_id, design_id: input.design_id, requested_by_partner_id: input.partner_id },
    { take: 1 }
  )
  if (!inquiry) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found on this design")
  }
  const responses: any[] = await service.listDesignInquiryResponses(
    { inquiry_id: inquiry.id },
    { take: 50 }
  )
  const blocked = amendBlockReason(inquiry, responses)
  if (blocked) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, blocked)

  // Photos must be this design's own (a maker is shown them).
  const refs = patch.reference_media_ids
  if (refs?.length) {
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "design",
      fields: ["id", "media_files"],
      filters: { id: input.design_id },
    })
    const own = new Set<string>(
      ((data?.[0]?.media_files as any[]) ?? [])
        .map((m: any) => (typeof m === "string" ? m : m?.id))
        .filter(Boolean)
    )
    const foreign = refs.filter((id) => !own.has(id))
    if (foreign.length) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Reference images must be this design's own photos (not: ${foreign.join(", ")})`
      )
    }
  }

  let facets = amendedFacets(inquiry.facets, patch)
  if (patch.sizes !== undefined || patch.full_sizes !== undefined) {
    const wrong =
      sizesProblem(facets.sizes, facets.quantity) ??
      (inquiry.purpose === "sample"
        ? sizesProblem(facets.full_sizes, Number(inquiry.full_quantity), "pieces for the full order")
        : facets.full_sizes?.length
          ? "Only a sample has sizes for a full order apart"
          : null)
    if (wrong) throw new MedusaError(MedusaError.Types.INVALID_DATA, wrong)
    facets = await facetsFromDesign(container, input.design_id, facets)
  }
  const update: Record<string, unknown> = { id: inquiry.id, facets }
  if (patch.note !== undefined) update.brief_note = patch.note ?? null
  if (refs !== undefined) update.reference_media_ids = refs?.length ? refs : null
  await service.updateDesignInquiries(update)
  return { inquiry, responses }
}

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerAmendEstimateRequestReq> & {
    params: { designId: string; requestId: string }
  },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const patch = req.validatedBody
  if (patchIsEmpty(patch)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Nothing to change")
  }

  const service: any = req.scope.resolve(DESIGN_INQUIRY_MODULE)
  // Takes turns with a maker's price: one that lands first closes the request to changes.
  const { inquiry, responses } = await (req.scope.resolve(Modules.LOCKING) as any).execute(
    [estimateRequestLockKey(req.params.requestId)],
    () => amend(req.scope, { request_id: req.params.requestId, design_id: design.id, partner_id: partner.id, patch }),
    { timeout: 10 }
  )

  // One bell each, so a maker who already opened it knows the ask moved.
  let notified = 0
  for (const r of responses) {
    try {
      await createPartnerNotification(req.scope as any, {
        partner_id: r.partner_id,
        title: "Estimate request updated",
        description: `${(design as any).name ?? "A design"}: the producer added details. Check before you send your price.`,
        url: `/inquiries/${inquiry.id}`,
        resource_type: "design_inquiry",
        resource_id: inquiry.id,
        trigger_type: "estimate_request_amended",
      } as any)
      notified++
    } catch {
      // Best-effort: the change is saved either way.
    }
  }

  const [saved]: any[] = await service.listDesignInquiries({ id: inquiry.id }, { take: 1 })
  res.status(200).json({
    request: {
      id: saved.id,
      facets: saved.facets,
      note: saved.brief_note ?? null,
      reference_media_ids: saved.reference_media_ids ?? [],
    },
    notified,
  })
}
