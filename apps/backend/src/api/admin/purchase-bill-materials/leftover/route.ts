/**
 * @route POST /admin/purchase-bill-materials/leftover — close a finished run's JYT fabric (#2990)
 * @scope admin
 *
 * Founder 2026-12-21: JYT owns the fabric. What the run did not cut goes back
 * to JYT (held at the maker as JYT's, for nobody) and the producer pays for
 * what was attached — no credit for leftover. This runs by itself when a run
 * completes; an admin uses it for a run that was FLAGGED because nothing was
 * logged as used (`admin_confirmed: true` after looking). `preview: true`
 * writes nothing.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { closeRunLeftovers } from "../../../../lib/jyt-materials"
import type { z } from "@medusajs/framework/zod"
import type { adminMaterialLeftoverSchema } from "../../material-earmarks/validators"

type Body = z.infer<typeof adminMaterialLeftoverSchema>

export const POST = async (req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) => {
  const body = req.validatedBody
  const out = await closeRunLeftovers(req.scope, body.run_id, {
    preview: body.preview === true,
    admin_confirmed: body.admin_confirmed === true,
    by: (req as any).auth_context?.actor_id ?? null,
  })
  res.json(out)
}
