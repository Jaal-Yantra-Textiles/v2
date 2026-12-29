import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { findOwnClaudeRow } from "../../../../../../lib/partner-claude/provider"
import { adminPartnerClaudeStatus } from "../../../../../../lib/partner-claude/status"
import { ENCRYPTION_MODULE } from "../../../../../../modules/encryption"
import { PARTNER_MODULE } from "../../../../../../modules/partner"
import { SOCIALS_MODULE } from "../../../../../../modules/socials"
import { deletePartnerProvider, savePartnerProvider } from "../../../../../partners/providers/lib"
import type { AdminPartnerClaudeKey } from "../validators"

/** Save the partner's OWN Claude key for them. It is stored encrypted and never sent back. */
export const POST = async (req: MedusaRequest<AdminPartnerClaudeKey>, res: MedusaResponse) => {
  const { id } = req.params
  await (req.scope.resolve(PARTNER_MODULE) as any).retrievePartner(id, { select: ["id"] })
  await savePartnerProvider(req.scope.resolve(SOCIALS_MODULE) as any, req.scope.resolve(ENCRYPTION_MODULE) as any, id, {
    category: "ai",
    provider: "anthropic",
    api_key: req.validatedBody.api_key,
  })
  res.json({ ai_assistant: await adminPartnerClaudeStatus(req.scope, id) })
}

export const DELETE = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  const row = await findOwnClaudeRow(req.scope, id)
  if (row) await deletePartnerProvider(req.scope.resolve(SOCIALS_MODULE) as any, id, row.id)
  res.json({ ai_assistant: await adminPartnerClaudeStatus(req.scope, id) })
}
