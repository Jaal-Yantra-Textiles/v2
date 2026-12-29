/**
 * #343 — which email account sends a message: the partner's own, or JYT's.
 *
 * A partner may add their own Resend account under Settings → Providers (a
 * `SocialPlatform` row, category `email`, owned via `metadata.partner_id`).
 *
 *  - On a dedicated instance (profile `store`) the instance belongs to one
 *    partner, so every email it sends uses that partner's active row, when
 *    there is one.
 *  - On JYT (profile `full`) only a send that names its partner
 *    (`notification.data._sender_partner_id`) is looked up. Every other send
 *    is untouched.
 *
 * No row, an inactive row, a row without a key or from-address, or any lookup
 * error → `null`, and the caller sends exactly as before with JYT's default.
 */
import { isStoreInstance } from "./instance-profile"
import { isPartnerOwnedPlatform, pickDefaultAccount, platformOwnerPartnerId } from "../modules/socials/lib/partner-providers"

export type PartnerEmailSender = {
  provider: "resend"
  api_key: string
  from: string
  partner_id: string
  platform_id: string
}

type Deps = {
  socials?: { listSocialPlatforms: (filters: any, config?: any) => Promise<any[]> } | null
  encryption?: { decrypt: (data: any) => string } | null
  logger?: { warn: (msg: string) => void } | null
}

const CACHE_MS = 30_000
const cache = new Map<string, { at: number; value: PartnerEmailSender | null }>()

/** After a partner changes their email row (and in tests). */
export function invalidatePartnerEmailSenderCache() {
  cache.clear()
}

export function formatFrom(email: string, name?: string | null): string {
  const n = String(name || "").replace(/["<>\r\n]/g, "").trim()
  return n ? `${n} <${email}>` : email
}

export async function resolvePartnerEmailSender(
  deps: Deps,
  hint: { partnerId?: string | null } = {}
): Promise<PartnerEmailSender | null> {
  const store = isStoreInstance()
  const partnerId = typeof hint.partnerId === "string" && hint.partnerId ? hint.partnerId : null
  // On JYT, a send that names no partner is JYT's own: never look anything up.
  if (!store && !partnerId) return null
  if (!deps.socials || !deps.encryption) return null

  const key = `${store ? "store" : "full"}:${partnerId ?? "*"}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value

  let value: PartnerEmailSender | null = null
  try {
    const rows = await deps.socials.listSocialPlatforms({ category: "email", status: "active" })
    // Several accounts may be saved; the partner's default one sends.
    const row: any = pickDefaultAccount(
      (rows || []).filter(
        (r: any) =>
          isPartnerOwnedPlatform(r) &&
          (partnerId ? platformOwnerPartnerId(r) === partnerId : true) &&
          r.api_config?.provider === "resend"
      ),
      "email"
    )
    if (row) {
      const cfg = row.api_config as Record<string, any>
      let apiKey: string | null = null
      if (cfg.api_key_encrypted) {
        try {
          apiKey = deps.encryption.decrypt(cfg.api_key_encrypted)
        } catch {
          apiKey = null
        }
      }
      if (apiKey && typeof cfg.from_email === "string" && cfg.from_email.includes("@")) {
        value = {
          provider: "resend",
          api_key: apiKey,
          from: formatFrom(cfg.from_email, cfg.from_name),
          partner_id: platformOwnerPartnerId(row)!,
          platform_id: row.id,
        }
      } else {
        deps.logger?.warn(
          `[partner-email] own email row ${row.id} has no usable key or from-address; using JYT's default`
        )
      }
    }
  } catch (e: any) {
    deps.logger?.warn(`[partner-email] lookup failed, using JYT's default: ${e?.message ?? e}`)
    value = null
  }
  cache.set(key, { at: Date.now(), value })
  return value
}
