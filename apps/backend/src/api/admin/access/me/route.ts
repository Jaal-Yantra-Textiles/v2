import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { accessMe } from "../../../../lib/access/read"
import { accessSubjectFromRequest } from "../../../../lib/access/rights"

/** What the signed-in person may do. Open to every staff user. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const subject = accessSubjectFromRequest(req)
  if (!subject) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Sign in first")
  res.json({ access: await accessMe(req.scope, subject) })
}
