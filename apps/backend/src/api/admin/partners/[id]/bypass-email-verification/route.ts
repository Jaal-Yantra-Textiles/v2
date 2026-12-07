import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../../../../modules/partner"
import { findPartnerAdminAuthIdentityId } from "../../../../../workflows/partners/steps/resolve-partner-admin-auth-identity"

/**
 * POST /admin/partners/:id/bypass-email-verification
 *
 * Marks EVERY team member's email as verified in the auth_verification
 * system, bypassing the login gate. Each member's login is found by their
 * email (the pairing `/partners/me` relies on). Before #2732 this took the
 * first auth identity it saw for the partner, so a member added later could
 * never be verified.
 *
 * Idempotent — members already verified are left alone.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const { id: partnerId } = req.params

  const partnerService = req.scope.resolve(PARTNER_MODULE) as any
  const partner = await partnerService.retrievePartner(partnerId).catch(() => null)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Partner not found")
  }

  const authModule: any = req.scope.resolve(Modules.AUTH)

  // Determine entity type from config (same as backfill job)
  let entityType = "email"
  try {
    const config = req.scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE)
    const forPartner = config?.projectConfig?.http?.authVerificationsPerActor?.partner
    const emailpass = (forPartner || []).find((v: any) => v?.auth_provider === "emailpass")
    if (emailpass?.entity_type) entityType = emailpass.entity_type
  } catch { /* default to "email" */ }

  const admins = await partnerService.listPartnerAdmins(
    { partner_id: partnerId },
    { select: ["id", "email", "partner_id"] }
  )

  const members: { email: string; already_verified: boolean }[] = []
  const now = new Date()
  for (const admin of admins as any[]) {
    const authIdentityId = await findPartnerAdminAuthIdentityId(req.scope, admin)
    if (!authIdentityId) continue // never had a login: nothing to verify
    const [emailpass] = await authModule.listProviderIdentities({
      provider: "emailpass",
      auth_identity_id: authIdentityId,
    })
    const email = emailpass?.entity_id
    if (!email) continue

    const [row] = await authModule.listAuthVerifications({
      auth_identity_id: authIdentityId,
      entity_id: email,
      entity_type: entityType,
    })
    if (row?.verified_at) {
      members.push({ email, already_verified: true })
      continue
    }
    if (row) {
      await authModule.updateAuthVerifications({ id: row.id, verified_at: now })
    } else {
      await authModule.createAuthVerifications([{
        auth_identity_id: authIdentityId,
        entity_id: email,
        entity_type: entityType,
        code_provider: "emailpass",
        requested_at: now,
        verified_at: now,
      }])
    }
    members.push({ email, already_verified: false })
  }

  if (!members.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "No team member of this partner has an email login yet"
    )
  }

  const newly = members.filter((m) => !m.already_verified)
  return res.json({
    partner_id: partnerId,
    // `email` kept for older callers: the first member this call verified.
    email: (newly[0] ?? members[0]).email,
    verified: true,
    already_verified: newly.length === 0,
    members,
  })
}
