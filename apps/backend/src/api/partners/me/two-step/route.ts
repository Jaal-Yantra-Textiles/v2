import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { twoStepAvailable } from "../../../../lib/auth/partner-two-step"

/**
 * GET /partners/me/two-step
 *
 * What the Settings → Security screen needs before it shows a button: is
 * two-step sign-in available on this server, and is it on for the person
 * signed in.
 *
 * `available` is false when the server has no `AUTH_MFA_ENCRYPTION_KEY`. The
 * screen then says "not available yet" instead of letting the person press
 * "Turn on" and read a server error. Turning it on and off, and the codes, go
 * through Medusa's own `/auth/mfa/*` routes; this route only reads.
 *
 * 200: { two_step: { available, status, enabled_factor_id, pending_factor_id } }
 *      status: "on" | "setting_up" | "off"
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const authIdentityId = req.auth_context?.auth_identity_id
  if (!authIdentityId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Missing auth identity")
  }

  const authModule: any = req.scope.resolve(Modules.AUTH)
  const factors: any[] = await authModule.listAuthMfa(
    { auth_identity_id: authIdentityId, status: ["enabled", "pending"] },
    { select: ["id", "status", "provider"] }
  )
  const enabled = factors.find((f) => f.status === "enabled") ?? null
  const pending = factors.find((f) => f.status === "pending") ?? null

  res.json({
    two_step: {
      available: twoStepAvailable(),
      status: enabled ? "on" : pending ? "setting_up" : "off",
      enabled_factor_id: enabled?.id ?? null,
      pending_factor_id: pending?.id ?? null,
    },
  })
}
