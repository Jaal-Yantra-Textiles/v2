/** GET /link/production/makers — #3062 slice 4: makers the instance's partner may hire (producer plan on JYT). */
import { MedusaError } from "@medusajs/framework/utils"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { linkFindMakers } from "../../../../lib/jyt-link-production"
import { PartnerSearchMakersQuery } from "../../../partners/makers/validators"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const parsed = PartnerSearchMakersQuery.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  res.json(await linkFindMakers(req.scope, linkCaller(req), parsed.data))
}
