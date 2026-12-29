import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { adminPartnerClaudeStatus, setPartnerAccess } from "../../../../../lib/partner-claude/status"
import { PARTNER_MODULE } from "../../../../../modules/partner"
import type { AdminPartnerAiAssistant } from "./validators"

/** Which model answers this partner's assistant, and who pays for it. */
export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  await (req.scope.resolve(PARTNER_MODULE) as any).retrievePartner(req.params.id, { select: ["id"] })
  res.json({ ai_assistant: await adminPartnerClaudeStatus(req.scope, req.params.id) })
}

export const POST = async (req: MedusaRequest<AdminPartnerAiAssistant>, res: MedusaResponse) => {
  await (req.scope.resolve(PARTNER_MODULE) as any).retrievePartner(req.params.id, { select: ["id"] })
  await setPartnerAccess(req.scope, req.params.id, req.validatedBody)
  res.json({ ai_assistant: await adminPartnerClaudeStatus(req.scope, req.params.id) })
}
