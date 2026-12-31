/**
 * @route GET /partners/designs/:designId/plan — the design's way to finished pieces: steps, days, fabric and who is on it
 * @scope partner (design OWNER). Reads only.
 *
 * Query: quantity, material_id, maker_id, per_piece (all optional; the last two
 * answer "what if" for a request not sent yet and save nothing).
 * A maker this producer may not ask reads as no maker: the fabric they hold is never told.
 *
 * Success: 200 -> { plan: { quantity, needs, phases, partners, fabric_options } }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { readDesignPlan } from "../../../../../lib/read-design-plan"
import { getPartnerFromAuthContext } from "../../../helpers"

const PlanQuery = z.object({
  quantity: z.coerce.number().int().positive().max(1_000_000).optional(),
  material_id: z.string().min(1).max(100).optional(),
  maker_id: z.string().min(1).max(100).optional(),
  per_piece: z.coerce.number().positive().max(1000).optional(),
})

export const GET = async (req: AuthenticatedMedusaRequest & { params: { designId: string } }, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "design",
    fields: ["id", "owner_partner_id", "created_at", "media_files"],
    filters: { id: req.params.designId, owner_partner_id: partner.id },
  })
  const design = data?.[0]
  // Someone else's design reads like a missing one.
  if (!design) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Design not found")
  const parsed = PlanQuery.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
    )
  }
  res.json({ plan: await readDesignPlan(req.scope, { design, producer_partner_id: partner.id, query: parsed.data }) })
}
