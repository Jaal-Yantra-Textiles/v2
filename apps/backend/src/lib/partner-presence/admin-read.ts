import { PARTNER_MODULE } from "../../modules/partner"
import { PARTNER_PUSH_MODULE } from "../../modules/partner-push"
import { summarizePartnerPresence, type PartnerPresence, type PresenceAdminRow } from "./index"

/**
 * What staff read about a partner's presence, added to the admin partner
 * reads (`GET /admin/partners`, `GET /admin/partners/:id`).
 *
 * Two reads for the whole page of partners, whatever its size: their logins'
 * timestamps and their registered phones. Read only.
 */
export type PartnerPresenceFields = PartnerPresence & {
  /**
   * Phones registered for push notifications (the Android / iPhone app, signed
   * in, notifications allowed). 0 = a push notification reaches nobody.
   */
  push_devices: number
}

export const readPartnerPresence = async (
  container: any,
  partnerIds: string[]
): Promise<Map<string, PartnerPresenceFields>> => {
  const ids = Array.from(new Set((partnerIds ?? []).filter(Boolean)))
  const out = new Map<string, PartnerPresenceFields>()
  if (!ids.length) return out

  const partnerService: any = container.resolve(PARTNER_MODULE)
  const pushService: any = container.resolve(PARTNER_PUSH_MODULE)
  const [admins, tokens] = await Promise.all([
    partnerService.listPartnerAdmins(
      { partner_id: ids },
      { select: ["id", "partner_id", "last_login", "last_active_at", "last_active_client"], take: 10000 }
    ) as Promise<(PresenceAdminRow & { partner_id: string })[]>,
    pushService.listPartnerPushTokens(
      { partner_id: ids },
      { select: ["id", "partner_id"], take: 10000 }
    ) as Promise<{ partner_id: string }[]>,
  ])

  const adminsByPartner = new Map<string, PresenceAdminRow[]>()
  for (const admin of admins ?? []) {
    const list = adminsByPartner.get(admin.partner_id) ?? []
    list.push(admin)
    adminsByPartner.set(admin.partner_id, list)
  }
  const pushByPartner = new Map<string, number>()
  for (const token of tokens ?? []) {
    pushByPartner.set(token.partner_id, (pushByPartner.get(token.partner_id) ?? 0) + 1)
  }
  for (const id of ids) {
    out.set(id, {
      ...summarizePartnerPresence(adminsByPartner.get(id)),
      push_devices: pushByPartner.get(id) ?? 0,
    })
  }
  return out
}

/** The same rows, each with its presence fields added. Nothing is removed. */
export const withPartnerPresence = async <T extends { id: string }>(
  container: any,
  partners: T[]
): Promise<(T & PartnerPresenceFields)[]> => {
  const presence = await readPartnerPresence(
    container,
    partners.map((p) => p?.id)
  )
  return partners.map((p) => ({ ...p, ...(presence.get(p.id) as PartnerPresenceFields) }))
}
