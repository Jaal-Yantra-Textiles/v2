/**
 * Which of a partner's admins is signed in? A partner token carries the
 * PARTNER's id (`actor_id`), never the admin's, so the person is found from the
 * login itself: its email, else its phone.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

import { PHONE_PIN_AUTH_PROVIDER } from "../modules/phone-pin-auth"

type AdminRow = { email?: string | null; phone?: string | null; is_active?: boolean | null }

/** The active admin behind this login, or null: no such login, no match, or switched off. */
export async function activeAdminForLogin<T extends AdminRow>(
  container: MedusaContainer,
  authIdentityId: string | null | undefined,
  admins: (T | null)[] | null | undefined
): Promise<T | null> {
  if (!authIdentityId) return null
  const identity = await (container.resolve(Modules.AUTH) as any)
    .retrieveAuthIdentity(authIdentityId, { relations: ["provider_identities"] })
    .catch(() => null)
  const logins: any[] = identity?.provider_identities ?? []
  const email = logins.find((p) => p?.provider === "emailpass")?.entity_id?.toLowerCase?.()
  const phone = logins.find((p) => p?.provider === PHONE_PIN_AUTH_PROVIDER)?.entity_id
  const rows = (admins ?? []).filter((a): a is T => !!a)
  const admin =
    (email && rows.find((a) => a.email?.toLowerCase?.() === email)) || (phone && rows.find((a) => a.phone && a.phone === phone)) || null
  return admin && admin.is_active !== false ? admin : null
}
