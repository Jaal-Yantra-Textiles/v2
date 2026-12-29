import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { adminPartnerClaudeStatus } from "../../../../../../lib/partner-claude/status"
import { ENCRYPTION_MODULE } from "../../../../../../modules/encryption"
import { PARTNER_MODULE } from "../../../../../../modules/partner"
import { SOCIALS_MODULE } from "../../../../../../modules/socials"
import { deletePartnerProvider, listStaffClaudeRows, setStaffClaudeKey } from "../../../../../partners/providers/lib"
import type { AdminPartnerClaudeKey } from "../validators"

/** Save the partner's OWN Claude key for them, in place of the one staff set before. Stored encrypted, never sent back. */
export const POST = async (req: MedusaRequest<AdminPartnerClaudeKey>, res: MedusaResponse) => {
  const { id } = req.params
  await (req.scope.resolve(PARTNER_MODULE) as any).retrievePartner(id, { select: ["id"] })
  await setStaffClaudeKey(
    req.scope.resolve(SOCIALS_MODULE) as any,
    req.scope.resolve(ENCRYPTION_MODULE) as any,
    id,
    req.validatedBody.api_key
  )
  res.json({ ai_assistant: await adminPartnerClaudeStatus(req.scope, id) })
}

/** Remove the key staff set. One the partner added is theirs to remove. */
export const DELETE = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  const socials = req.scope.resolve(SOCIALS_MODULE) as any
  for (const row of await listStaffClaudeRows(socials, id)) await deletePartnerProvider(socials, id, row.id)
  res.json({ ai_assistant: await adminPartnerClaudeStatus(req.scope, id) })
}
