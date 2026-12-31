// spec pass ledger proof: temporary line, removed before review
import { Modules } from "@medusajs/framework/utils"

/** The signed-in staff member's email, for the record. Undefined when it cannot be read. */
export async function actorEmail(req: {
  auth_context?: { actor_id?: string }
  scope: any
}): Promise<string | undefined> {
  const id = req.auth_context?.actor_id
  if (!id) return undefined
  const user = await req.scope
    .resolve(Modules.USER)
    .retrieveUser(id, { select: ["id", "email"] })
    .catch(() => null)
  return user?.email ?? undefined
}
