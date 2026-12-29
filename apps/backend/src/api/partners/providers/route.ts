import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { jytSocialProviders, socialCallbackUrl } from "../../../lib/social-sign-in/apps"
import { partnerClaudeStatus } from "../../../lib/partner-claude/status"
import { paymentAccountSummary } from "../../../lib/partner-payment-summary"
import { ENCRYPTION_MODULE } from "../../../modules/encryption"
import { PARTNER_PAYMENT_CONFIG_MODULE } from "../../../modules/partner-payment-config"
import { SOCIALS_MODULE } from "../../../modules/socials"
import { getPartnerFromAuthContext } from "../helpers"
import { jytDefaults, listPartnerProviders, savePartnerProvider } from "./lib"
import type { CreatePartnerProvider } from "./validators"

/**
 * #343 — Settings → Providers. GET: each category with "JYT default" or the
 * partner's own account (secrets never returned, only a masked hint).
 * POST: add an account; the others stay.
 */
async function partnerId(req: AuthenticatedMedusaRequest): Promise<string> {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }
  return partner.id
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const id = await partnerId(req)
  const social = await jytSocialProviders(req.scope)
  const [providers, ai_assistant, payment] = await Promise.all([
    listPartnerProviders(req.scope.resolve(SOCIALS_MODULE) as any, id, { ...jytDefaults(), social }),
    // Read only: whether JYT provides Claude, and its limit, are staff's to set.
    partnerClaudeStatus(req.scope, id),
    paymentAccountSummary(req.scope.resolve(PARTNER_PAYMENT_CONFIG_MODULE) as any, id),
  ])
  const jyt_provided = {
    on: ai_assistant.provided.enabled,
    name: "Claude, provided by JYT",
    ...(ai_assistant.provided.limit_reached ? { note: "Limit reached this month" } : {}),
  }
  res.json({
    ...providers,
    categories: providers.categories.map((c) =>
      c.category === "ai" ? { ...c, jyt_provided } : c.category === "payment" ? { ...c, ...payment } : c
    ),
    ai_assistant,
    /** To paste into the partner's own Google or Facebook app. */
    social_callback_url: socialCallbackUrl(),
  })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<CreatePartnerProvider>,
  res: MedusaResponse
) => {
  const id = await partnerId(req)
  const { provider } = await savePartnerProvider(
    req.scope.resolve(SOCIALS_MODULE) as any,
    req.scope.resolve(ENCRYPTION_MODULE) as any,
    id,
    req.validatedBody
  )
  res.status(201).json({ provider })
}
