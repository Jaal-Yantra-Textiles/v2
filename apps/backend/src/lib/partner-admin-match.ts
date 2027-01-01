/**
 * Which of a partner's admins is signed in? A partner token carries the
 * PARTNER's id (`actor_id`), never the admin's, so the person is found from the
 * login itself: its email, else its phone.
 */
import type { MedusaContainer } from "@medusajs/framework/types"

import { loginIdentitiesFor, matchTeamRow } from "./partner-actor"

type AdminRow = { email?: string | null; phone?: string | null; is_active?: boolean | null }

/** The active admin behind this login, or null: no such login, no match, or switched off. */
export async function activeAdminForLogin<T extends AdminRow>(
  container: MedusaContainer,
  authIdentityId: string | null | undefined,
  admins: (T | null)[] | null | undefined
): Promise<T | null> {
  if (!authIdentityId) return null
  const logins = await loginIdentitiesFor(container, authIdentityId).catch(() => [])
  const admin = matchTeamRow(admins, logins)
  return admin && admin.is_active !== false ? admin : null
}
