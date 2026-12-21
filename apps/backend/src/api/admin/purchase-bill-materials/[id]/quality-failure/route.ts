/**
 * @route POST /admin/purchase-bill-materials/:id/quality-failure — JYT's quality check failed fabric after the maker's count (#2990)
 * @scope admin
 *
 * `remedy: replace` — ONE free replacement of the failed metres from a JYT
 * shelf (new hold, zero-priced line marked as a replacement, sent to the
 * maker). `remedy: credit` — the failed metres credited in full (cost + fee +
 * GST in proportion) on the producer's bill; on an on-account line this lowers
 * what is owed. Never a money refund; never more than the line was billed;
 * nothing for the maker's labour. Once per original line. `preview: true`
 * writes nothing.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { recordMaterialQualityFailure } from "../../../../../lib/jyt-materials"
import type { z } from "@medusajs/framework/zod"
import type { adminMaterialQualityFailureSchema } from "../../../material-earmarks/validators"

type Body = z.infer<typeof adminMaterialQualityFailureSchema>

export const POST = async (req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) => {
  const body = req.validatedBody
  const out = await recordMaterialQualityFailure(req.scope, {
    line_id: req.params.id,
    failed_quantity: body.failed_quantity,
    remedy: body.remedy,
    notes: body.notes,
    photos: body.photos ?? [],
    location_id: body.location_id ?? null,
    preview: body.preview === true,
    by: (req as any).auth_context?.actor_id ?? null,
  })
  res.json(out)
}
