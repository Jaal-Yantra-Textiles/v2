/**
 * POST /partners/sso/exchange — #343 global sign-on, instance side.
 *
 * Body `{ pass }`: the one-minute pass JYT handed out (GET /partners/me/instance
 * on JYT). If JYT signed it, for THIS instance, it is fresh and unused, the
 * answer is this instance's own ordinary partner token, so every partner
 * route here works unchanged.
 *
 * The first time a partner arrives, their partner record is made here under
 * the SAME id as on JYT, with the signed-in admin as owner. Nobody gets a
 * password on the instance: its login is JYT. A second admin of the same
 * partner is added on their first arrival.
 *
 * Only a store instance answers; on JYT this route does not exist (404).
 */
import { randomBytes } from "node:crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { ConfigModule } from "@medusajs/framework/types"
import { generateJwtTokenForAuthIdentity } from "@medusajs/medusa/api/auth/utils/generate-jwt-token"

import { isStoreInstance } from "../../../../lib/instance-profile"
import { consumePass, verifyInstancePass } from "../../../../lib/instance-pass"
import { PARTNER_MODULE } from "../../../../modules/partner"
import createPartnerAdminWorkflow from "../../../../workflows/partner/create-partner-admin"

type Body = { pass?: string }

export const POST = async (req: MedusaRequest<Body>, res: MedusaResponse) => {
  if (!isStoreInstance()) {
    return res.status(404).json({ type: "not_found", message: "Not found" })
  }
  const refuse = (message: string) => res.status(401).json({ message })

  const token = (req.validatedBody as Body | undefined)?.pass ?? (req.body as Body)?.pass
  if (typeof token !== "string" || !token) {
    return res.status(400).json({ message: "pass is required" })
  }

  const verified = verifyInstancePass(token)
  if (!verified.ok) return refuse(verified.message)
  const { claims } = verified
  if (!consumePass(claims.jti, claims.exp)) {
    return refuse("This sign-in link was already used. Open your store from JYT again.")
  }

  const partnerId = claims.sub
  const email = claims.admin.email.toLowerCase()
  const authModule: any = req.scope.resolve(Modules.AUTH)
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const partnerService: any = req.scope.resolve(PARTNER_MODULE)

  // 1. The login for this email on this instance: found, or made with a
  //    random password nobody is told (sign-in here is always through JYT).
  const [existingProvider] = await authModule.listProviderIdentities({
    provider: "emailpass",
    entity_id: email,
  })
  let authIdentityId: string | undefined = existingProvider?.auth_identity_id
  if (!authIdentityId) {
    const registered = await authModule.register("emailpass", {
      body: { email, password: randomBytes(24).toString("base64url") },
    })
    if (!registered?.success || !registered.authIdentity?.id) {
      return res.status(500).json({ message: "Could not set up your sign-in on this store" })
    }
    authIdentityId = registered.authIdentity.id
  }

  // 2. The partner, under JYT's id.
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "status", "admins.id", "admins.email", "admins.is_active"],
    filters: { id: partnerId },
  })
  let partner = partners?.[0]
  if (partner?.status === "inactive") {
    return refuse("This store's partner account is switched off")
  }

  if (!partner) {
    await createPartnerAdminWorkflow(req.scope).run({
      input: {
        partner: {
          id: partnerId,
          name: claims.partner.name,
          handle: claims.partner.handle ?? undefined,
          workspace_type: (claims.partner.workspace_type as any) ?? undefined,
          status: "active",
          is_verified: true,
        } as any,
        admin: {
          email,
          first_name: claims.admin.first_name ?? undefined,
          last_name: claims.admin.last_name ?? undefined,
          role: "owner",
        },
        authIdentityId: authIdentityId!,
      },
    })
  } else {
    // 3. A partner already here: make sure this admin is one of its admins.
    const admin = (partner.admins ?? []).find(
      (a: any) => a?.email?.toLowerCase?.() === email
    )
    if (admin?.is_active === false) {
      return refuse("Your admin access to this store is switched off")
    }
    if (!admin) {
      await partnerService.createPartnerAdmins({
        email,
        first_name: claims.admin.first_name ?? null,
        last_name: claims.admin.last_name ?? null,
        role: "admin",
        partner_id: partnerId,
      })
    }
  }

  // 4. The login points at this partner (also repairs a login that existed
  //    before, e.g. one first made for another purpose).
  const identity = await authModule.retrieveAuthIdentity(authIdentityId)
  const appMetadata = identity?.app_metadata ?? {}
  if (appMetadata.partner_id && appMetadata.partner_id !== partnerId) {
    return refuse("This email already signs in to another partner on this store")
  }
  if (appMetadata.partner_id !== partnerId) {
    await authModule.updateAuthIdentities({
      id: authIdentityId,
      app_metadata: { ...appMetadata, partner_id: partnerId },
    })
  }

  // 5. This instance's own token, minted the way a normal login is.
  const configModule = req.scope.resolve<ConfigModule>(ContainerRegistrationKeys.CONFIG_MODULE)
  const http: any = configModule.projectConfig.http ?? {}
  const fresh = await authModule.retrieveAuthIdentity(authIdentityId, {
    relations: ["provider_identities"],
  })
  const localToken = await generateJwtTokenForAuthIdentity(
    { authIdentity: fresh, actorType: "partner", authProvider: "emailpass", container: req.scope } as any,
    { secret: http.jwtSecret, expiresIn: http.jwtExpiresIn, options: http.jwtOptions } as any
  )

  return res.status(200).json({ token: localToken, partner_id: partnerId })
}
