/** POST /link/production/designs — #3062 slice 4: a design owned by the instance's partner, once per reference_id. */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { linkCreateDesign } from "../../../../lib/jyt-link-production"
import type { LinkProductionDesignBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkProductionDesignBody>, res: MedusaResponse) => {
  const out = await linkCreateDesign(req.scope, linkCaller(req), req.validatedBody as any)
  res.status(out.replayed ? 200 : 201).json(out)
}
