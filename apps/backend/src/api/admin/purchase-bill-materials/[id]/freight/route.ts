/**
 * @route POST /admin/purchase-bill-materials/:id/freight — bill half the freight to the maker on the producer's bill (#2990)
 * @scope admin
 *
 * Send the ACTUAL freight; the producer is billed half of it (founder
 * 2026-12-21), rounded down to the paisa, with no fee. JYT absorbs the rest;
 * both figures are kept. Stating it again replaces the earlier figure. Refused on a withdrawn or lapsed line.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { setMaterialFreight } from "../../../../../lib/jyt-materials"
import { adminMaterialFreightSchema } from "../../../material-earmarks/validators"

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = adminMaterialFreightSchema.safeParse((req as any).validatedBody ?? req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`)
  }
  const out = await setMaterialFreight(req.scope, {
    line_id: req.params.id,
    amount: parsed.data.amount,
    notes: parsed.data.notes ?? null,
    by: (req as any).auth_context?.actor_id ?? null,
  })
  res.json(out)
}
