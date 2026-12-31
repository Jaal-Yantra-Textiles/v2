/**
 * @route POST /partners/estimate-jobs/:jobId/fault-reply — the maker answers a producer's failed check on their sample
 * @scope partner
 *
 * `my_mistake: true` → they make another at their own cost. `false` + a note →
 * JYT decides. Only the job's own maker, and only while the question is open.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { replyToSampleFault } from "../../../../../workflows/design-inquiries/sample-fault"
import { getPartnerFromAuthContext } from "../../../helpers"
import type { PartnerSampleFaultReplyReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<PartnerSampleFaultReplyReq>, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  const { my_mistake, note } = req.validatedBody
  res.status(201).json({ reply: await replyToSampleFault(req.scope, { job_id: req.params.jobId, maker_partner_id: partner.id, my_mistake, note }) })
}
