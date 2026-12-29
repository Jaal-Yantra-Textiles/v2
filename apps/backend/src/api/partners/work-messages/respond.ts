import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { messageView, partnerNames } from "../../../lib/work-messages"
import { getPartnerFromAuthContext } from "../helpers"

export const signedInPartnerId = async (req: AuthenticatedMedusaRequest): Promise<string> => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner.id
}

/** 201 for a message that went out now, 200 for one that already had (a double tap). */
export const sendAnswer = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse,
  callerId: string,
  { row, already_sent }: { row: any; already_sent: boolean }
) => {
  const names = await partnerNames(req.scope, [row.from_partner_id, row.to_partner_id])
  const message = messageView(row, names, callerId)
  res.status(already_sent ? 200 : 201).json({ message, already_sent, delivery: message.delivery })
}
