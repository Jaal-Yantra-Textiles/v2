/**
 * Whose Google or Facebook app a store signs shoppers in with.
 *
 *  1. The partner's own, when one is in use (Settings > Providers). If its
 *     last check failed there is no button: we do not quietly swap in ours.
 *  2. JYT's: the External Platforms row in category "authentication".
 *  3. None, and the store shows no button.
 *
 * On a dedicated server only 1 exists. JYT's keys are never copied there, and
 * a row without an owner is not read there either.
 */
import { ENCRYPTION_MODULE } from "../../modules/encryption"
import { SOCIALS_MODULE } from "../../modules/socials"
import {
  isOwnedBy,
  isPartnerOwnedPlatform,
  pickDefaultAccount,
  SOCIAL_LOGIN_CATEGORY,
} from "../../modules/socials/lib/partner-providers"
import { isStoreInstance } from "../instance-profile"
import { checkSocialApp, readSignedRequest, sha256, SOCIAL_PROVIDERS, type AppKeys, type SocialProvider } from "./protocol"

export const JYT_APP_CATEGORY = "authentication"

/** The one address Google and Facebook send people back to, on this server. */
export const socialCallbackUrl = () =>
  `${(process.env.MEDUSA_BACKEND_URL || "https://v3.jaalyantra.com").trim().replace(/\/+$/, "")}/social-sign-in/callback`

export type SocialApp = AppKeys & { platform_id: string; provider: SocialProvider; owner: "partner" | "jyt" }

/** The app's id and secret from a stored row, or null when either is missing or unreadable. */
export function keysOfRow(row: any, encryption: { decrypt: (d: any) => string }): AppKeys | null {
  const cfg = row?.api_config ?? {}
  const client_id = String(cfg.client_id ?? "").trim()
  try {
    const secret = cfg.api_key_encrypted
      ? encryption.decrypt(cfg.api_key_encrypted)
      : cfg.client_secret_encrypted
        ? encryption.decrypt(cfg.client_secret_encrypted)
        : String(cfg.client_secret ?? "")
    return client_id && secret ? { client_id, secret } : null
  } catch {
    return null
  }
}

/** JYT's own app has no "last check" on its row, so its answer is remembered here. */
const jytChecks = new Map<string, { ok: boolean; until: number }>()
const checkKey = (row: any, keys: AppKeys) => `${row.id}:${sha256(`${keys.client_id}|${keys.secret}`)}`
const GOOD_FOR_MS = 6 * 60 * 60_000
const BAD_FOR_MS = 60_000

async function jytAppWorks(row: any, provider: SocialProvider, keys: AppKeys): Promise<boolean> {
  const key = checkKey(row, keys)
  const known = jytChecks.get(key)
  if (known && known.until > Date.now()) return known.ok
  const check = await checkSocialApp(provider, keys, socialCallbackUrl())
  // Google or Facebook being down says nothing about the keys.
  const ok = check.unreachable ? known?.ok === true : check.ok
  jytChecks.set(key, { ok, until: Date.now() + (check.ok ? GOOD_FOR_MS : BAD_FOR_MS) })
  return ok
}

export const forgetSocialAppChecks = () => jytChecks.clear()

export async function socialAppFor(
  container: any,
  provider: SocialProvider,
  partnerId: string | null
): Promise<SocialApp | null> {
  const socials: any = container.resolve(SOCIALS_MODULE)
  const encryption: any = container.resolve(ENCRYPTION_MODULE)
  const rows: any[] = (
    await socials.listSocialPlatforms({ category: [SOCIAL_LOGIN_CATEGORY, JYT_APP_CATEGORY], status: "active" }, { take: null })
  ).filter((r: any) => r?.api_config?.provider === provider)

  const own = partnerId
    ? pickDefaultAccount(rows.filter((r) => isOwnedBy(r, partnerId)), SOCIAL_LOGIN_CATEGORY)
    : null
  if (own) {
    const keys = keysOfRow(own, encryption)
    return keys && own.metadata?.last_check?.ok === true ? { ...keys, platform_id: own.id, provider, owner: "partner" } : null
  }
  if (isStoreInstance()) return null

  const jyt = rows
    .filter((r) => r.category === JYT_APP_CATEGORY && !isPartnerOwnedPlatform(r))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0]
  const keys = jyt ? keysOfRow(jyt, encryption) : null
  if (!keys || !(await jytAppWorks(jyt, provider, keys))) return null
  return { ...keys, platform_id: jyt.id, provider, owner: "jyt" }
}

/** The buttons JYT's own apps give a shop with none of its own. */
export async function jytSocialProviders(container: any): Promise<SocialProvider[]> {
  const apps = await Promise.all(SOCIAL_PROVIDERS.map((p) => socialAppFor(container, p, null)))
  return SOCIAL_PROVIDERS.filter((_, i) => apps[i])
}

/** The provider refused these keys during a sign-in: take the button away. */
export async function markAppRefused(container: any, app: SocialApp): Promise<void> {
  if (app.owner === "partner") {
    await (container.resolve(SOCIALS_MODULE) as any).updateSocialPlatforms({
      id: app.platform_id,
      metadata: {
        last_check: {
          ok: false,
          message: "A shopper couldn't sign in: these keys were refused. Copy them again, then press Test.",
          at: new Date().toISOString(),
        },
      },
    })
  } else {
    jytChecks.set(checkKey({ id: app.platform_id }, app), { ok: false, until: Date.now() + BAD_FOR_MS })
  }
}

/**
 * Which Facebook app signed this request, and for whom. Every Facebook app
 * saved here is tried, switched off ones too: people who signed in with an
 * app may ask to be forgotten after it was replaced. A partner's app counts
 * only once Facebook accepted its ID and secret together: else anybody could
 * save another shop's public app ID with a secret of their own, and delete.
 */
export async function facebookAppOfRequest(
  container: any,
  signedRequest: unknown
): Promise<{ client_id: string; user_id: string } | null> {
  const encryption: any = container.resolve(ENCRYPTION_MODULE)
  const rows: any[] = await (container.resolve(SOCIALS_MODULE) as any).listSocialPlatforms(
    { category: [SOCIAL_LOGIN_CATEGORY, JYT_APP_CATEGORY] },
    { take: null }
  )
  for (const row of rows) {
    if (row?.api_config?.provider !== "facebook") continue
    if (row.category === SOCIAL_LOGIN_CATEGORY && row.metadata?.last_check?.ok !== true) continue
    const keys = keysOfRow(row, encryption)
    const read = keys ? readSignedRequest(signedRequest, keys.secret) : null
    if (keys && read) return { client_id: keys.client_id, user_id: read.user_id }
  }
  return null
}
