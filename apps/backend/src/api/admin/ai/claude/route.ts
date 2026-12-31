import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { claudeOverview, setBudget } from "../../../../lib/partner-claude/status"
import type { AdminClaudeBudget } from "./validators"

/** Claude for partners: the monthly limits, what is used, and by whom. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json({ claude: await claudeOverview(req.scope) })
}

export const POST = async (req: MedusaRequest<AdminClaudeBudget>, res: MedusaResponse) => {
  await setBudget(req.scope, req.validatedBody)
  res.json({ claude: await claudeOverview(req.scope) })
}
