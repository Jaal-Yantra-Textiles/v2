/**
 * POST /link/deposit/topup — #3062: start a PayU payment that adds to THIS
 * partner's deposit with JYT. Always on JYT's own PayU account. The deposit
 * is credited only when PayU itself confirms the payment (webhook, or the
 * instance calling /link/payu/verify with the txnid), never from this call.
 */
import { randomUUID } from "node:crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { linkCaller } from "../../../../lib/jyt-link"
import { DEPOSIT_TOPUP_PURPOSE } from "../../../../lib/jyt-link-maker-orders"
import { containerLinkPayuDeps, linkPayuSession } from "../../../../lib/jyt-link-payu"
import type { LinkDepositTopupBody } from "../validators"

export const POST = async (req: MedusaRequest<LinkDepositTopupBody>, res: MedusaResponse) => {
  const body = req.validatedBody as LinkDepositTopupBody
  // One pending row and nothing to undo: a plain call, not a workflow.
  const out = await linkPayuSession(
    containerLinkPayuDeps(req.scope),
    linkCaller(req),
    { ...body, currency_code: "inr", reference: `deposit_topup_${randomUUID()}`, productinfo: "JYT balance top-up" },
    { purpose: DEPOSIT_TOPUP_PURPOSE }
  )
  res.json(out)
}
