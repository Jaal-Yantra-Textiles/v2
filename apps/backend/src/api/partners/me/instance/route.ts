/**
 * GET /partners/me/instance — #343 global sign-on, JYT side.
 *
 * Clients ask this after sign-in. `instance: null` means the partner's shop
 * lives on JYT (every partner today). Otherwise the answer names where the
 * shop's calls go and carries a one-minute pass the client swaps there
 * (POST <api_url>/partners/sso/exchange) for that instance's own token.
 *
 * The caller has already cleared JYT's sign-in and two-step checks (the
 * global `/partners*` guard runs before this), which is why the instance does
 * not ask for two-step again.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { isStoreInstance } from "../../../../lib/instance-profile"
import { dedicatedInstanceFor, mintInstancePass } from "../../../../lib/instance-pass"
import { PHONE_PIN_AUTH_PROVIDER } from "../../../../modules/phone-pin-auth"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  // An instance is itself the shop: it never points anywhere else.
  if (isStoreInstance()) {
    return res.json({ instance: null })
  }

  const auth: any = (req as any).auth_context
  const partnerId: string | undefined = auth?.actor_id
  if (!partnerId) {
    return res.status(401).json({ message: "Unauthorized" })
  }

  const instance = dedicatedInstanceFor(partnerId)
  if (!instance) {
    return res.json({ instance: null })
  }

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: [
      "id",
      "name",
      "handle",
      "status",
      "workspace_type",
      "admins.email",
      "admins.phone",
      "admins.first_name",
      "admins.last_name",
      "admins.is_active",
    ],
    filters: { id: partnerId },
  })
  const partner = partners?.[0]
  if (!partner || partner.status === "inactive") {
    return res.status(401).json({ message: "Partner not found or inactive" })
  }

  // Which of the partner's admins is this? The same match the refresh route
  // makes: the login's email, else its phone.
  const authModule: any = req.scope.resolve(Modules.AUTH)
  const identity = auth?.auth_identity_id
    ? await authModule
        .retrieveAuthIdentity(auth.auth_identity_id, { relations: ["provider_identities"] })
        .catch(() => null)
    : null
  const providers: any[] = identity?.provider_identities ?? []
  const email = providers.find((p) => p?.provider === "emailpass")?.entity_id?.toLowerCase?.()
  const phone = providers.find((p) => p?.provider === PHONE_PIN_AUTH_PROVIDER)?.entity_id
  const admins: any[] = (partner.admins ?? []).filter(Boolean)
  const admin =
    (email && admins.find((a) => a?.email?.toLowerCase?.() === email)) ||
    (phone && admins.find((a) => a?.phone && a.phone === phone)) ||
    null
  if (!admin || admin.is_active === false || !admin.email) {
    return res.status(401).json({ message: "No active partner admin for this sign-in" })
  }

  const { pass, expires_in } = mintInstancePass({
    instance,
    partner: {
      id: partner.id,
      name: partner.name,
      handle: partner.handle,
      workspace_type: partner.workspace_type,
    },
    admin: {
      email: admin.email.toLowerCase(),
      first_name: admin.first_name,
      last_name: admin.last_name,
      phone: admin.phone,
    },
  })

  return res.json({
    instance: { api_url: instance.api_url, audience: instance.audience },
    pass,
    expires_in,
  })
}
