import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import type { ConfigModule } from "@medusajs/framework/types"
import { AuthEvents, ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { generateJwtTokenForAuthIdentity } from "@medusajs/medusa/api/auth/utils/generate-jwt-token"

import type { ConfirmPartnerTwoStepInput } from "../../validators"

/**
 * POST /partners/me/two-step/confirm   { factor_id, code }
 *
 * The last step of turning two-step sign-in ON: the person has scanned the QR
 * code (`POST /auth/mfa/factors`) and types the first code their app shows.
 *
 * One call, three things, in this order:
 *   1. the code is checked and the factor switched on (Medusa's `verifyAuthMfa`);
 *   2. ten recovery codes are made and returned, this once;
 *   3. a fresh sign-in token is returned that RECORDS the second step.
 *
 * Why (3), and why this is not Medusa's own `/auth/mfa/factors/:id/verify`:
 * from the moment the factor is on, every `/partners/*` request from a session
 * with no finished second step is refused (`enforcePartnerTwoStep`). The token
 * this person is holding is such a session, so the core route would sign them
 * out mid-screen, before they had read their recovery codes. They have just
 * proved a current code from the authenticator app, so recording that step on
 * their new token is simply true.
 *
 * 🔴 Order matters. The token is minted last: if anything before it throws,
 * the person keeps a session the guard may refuse, and signs in again with
 * their code. They are never left signed in without having proved one.
 *
 * 200: { two_step: { status: "on" }, recovery_codes: string[], token }
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<ConfirmPartnerTwoStepInput>,
  res: MedusaResponse
) => {
  const authIdentityId = req.auth_context?.auth_identity_id
  if (!authIdentityId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Missing auth identity")
  }
  const { factor_id: factorId, code } = req.validatedBody

  const authModule: any = req.scope.resolve(Modules.AUTH)

  // Scoped to this person: someone else's factor id reads as "not found".
  const factor = await authModule.retrieveAuthMfa({ id: factorId, auth_identity_id: authIdentityId })
  if (factor.status !== "pending") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This set-up has already been finished or cancelled. Start again."
    )
  }

  const verified = await authModule.verifyAuthMfa({
    id: factorId,
    auth_identity_id: authIdentityId,
    code,
  })
  if (verified.status !== "enabled") {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Two-step sign-in could not be turned on")
  }
  const completedAt = new Date()

  // The same event Medusa's own route emits, so anything listening still hears it.
  await req.scope.resolve(Modules.EVENT_BUS).emit({
    name: AuthEvents.MFA_ENABLED,
    data: {
      auth_identity_id: verified.auth_identity_id,
      mfa_id: verified.id,
      provider: verified.provider,
    },
  })

  const { codes } = await authModule.generateAuthMfaRecoveryCodes({ auth_identity_id: authIdentityId })

  const authIdentity = await authModule.retrieveAuthIdentity(authIdentityId, {
    relations: ["provider_identities"],
  })
  const http: any =
    req.scope.resolve<ConfigModule>(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig.http ?? {}
  const providers: string[] = (authIdentity.provider_identities ?? []).map((p: any) => p?.provider)
  const authProvider =
    (req.auth_context as any).auth_provider || (providers.includes("emailpass") ? "emailpass" : undefined)

  const token = await generateJwtTokenForAuthIdentity(
    {
      authIdentity,
      actorType: "partner",
      authProvider,
      container: req.scope,
      mfaEnabled: true,
      mfaChallengeCompletedAt: completedAt,
    } as any,
    {
      secret: http.jwtSecret,
      expiresIn: http.jwtExpiresIn,
      options: http.jwtOptions,
    } as any
  )

  res.json({ two_step: { status: "on" }, recovery_codes: codes, token })
}
