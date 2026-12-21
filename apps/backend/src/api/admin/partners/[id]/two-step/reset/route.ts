import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError, Modules } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../../../../../modules/partner"
import { findPartnerAdminAuthIdentityId } from "../../../../../../workflows/partners/steps/resolve-partner-admin-auth-identity"
import type { AdminResetPartnerTwoStepReq } from "./validators"

/**
 * POST /admin/partners/:id/two-step/reset   { email }
 *
 * The way back in for a partner team member who lost BOTH their phone and
 * their recovery codes: turns two-step sign-in off for that one person, so
 * their password alone signs them in again and they can set it up afresh.
 *
 * 🔴 This removes a security step on someone's account. Before calling it,
 * make sure the person asking really is that team member (call them on the
 * number we already have, not one given in the request).
 *
 * How it turns the factor off: the auth module is set to demand a code before
 * an enabled factor can be disabled (`mfa.disable_policy: "challenge"`), and it
 * has no "operator override". So this mints ONE fresh recovery code for the
 * identity (which also throws away every old recovery code) and spends it on
 * the disable, all through the module's public methods. Nothing is left behind:
 * no factor, no recovery codes (the integration test turns two-step back on
 * afterwards and checks that no recovery code is offered).
 *
 * Idempotent: a person without two-step on comes back `was_on: false`.
 */
export const POST = async (
  req: MedusaRequest<AdminResetPartnerTwoStepReq>,
  res: MedusaResponse
) => {
  const partnerId = req.params.id
  const email = req.validatedBody.email.trim().toLowerCase()

  const partnerService: any = req.scope.resolve(PARTNER_MODULE)
  const admins: any[] = await partnerService.listPartnerAdmins(
    { partner_id: partnerId },
    { select: ["id", "email", "partner_id"] }
  )
  const admin = admins.find((a) => a?.email?.toLowerCase?.() === email)
  if (!admin) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "No team member of this partner signs in with that email"
    )
  }

  const authIdentityId = await findPartnerAdminAuthIdentityId(req.scope, admin)
  if (!authIdentityId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "That team member has no login yet")
  }

  const authModule: any = req.scope.resolve(Modules.AUTH)
  const factors: any[] = await authModule.listAuthMfa(
    { auth_identity_id: authIdentityId, status: ["enabled", "pending"] },
    { select: ["id", "status", "provider"] }
  )

  let wasOn = false
  for (const factor of factors) {
    if (factor.status === "enabled") {
      wasOn = true
      const { codes } = await authModule.generateAuthMfaRecoveryCodes({
        auth_identity_id: authIdentityId,
        count: 1,
      })
      await authModule.disableAuthMfa({ id: factor.id, method: "recovery_code", code: codes[0] })
      // Under the "challenge" policy the disable spent that code. Under the
      // "session" policy it did not look at it, so spend it here: a reset must
      // not leave a working recovery code behind either way.
      await authModule
        .useAuthMfaRecoveryCode({ auth_identity_id: authIdentityId, code: codes[0] })
        .catch(() => undefined)
    } else {
      // A half-finished setup: never enabled, so no code is asked for.
      await authModule.disableAuthMfa({ id: factor.id })
    }
  }

  // Read it back: the answer reports what the database now says, not what we asked for.
  const left: any[] = await authModule.listAuthMfa(
    { auth_identity_id: authIdentityId, status: "enabled" },
    { select: ["id"] }
  )
  if (left.length) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Two-step sign-in is still on for that team member; nothing was changed"
    )
  }

  res.json({ partner_id: partnerId, email: admin.email, was_on: wasOn, two_step: "off" })
}
