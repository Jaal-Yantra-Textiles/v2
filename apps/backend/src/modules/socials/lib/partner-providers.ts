/**
 * #343 — a partner's own providers, kept in the External Platform store
 * (`SocialPlatform`).
 *
 * Every partner uses JYT's providers by default. A partner can switch a
 * category (email first; later storage, payment, shipping, ai, social login)
 * to their own account. That account is a `SocialPlatform` row owned by the
 * partner through `metadata.partner_id`:
 *
 *  - on JYT (profile `full`) the table also holds JYT's own rows, and other
 *    partners' rows. Only a row whose `metadata.partner_id` is this partner's
 *    id is theirs; everything else answers "not found".
 *  - on a dedicated instance (profile `store`) the rows live in the
 *    instance's own database, with the same owner mark.
 *
 * JYT readers that pick "the active email row" (Resend webhooks, IMAP sync)
 * skip partner-owned rows via `isPartnerOwnedPlatform`, so a partner's key is
 * never mistaken for JYT's.
 *
 * Secrets go in encrypted (`<field>_encrypted`) and never come back: the
 * partner sees only a masked hint (`…abcd`).
 */
import type EncryptionService from "../../encryption/service"

/** Categories a partner may own a row for. Grows slice by slice. */
export const PARTNER_PROVIDER_CATEGORIES = ["email"] as const
export type PartnerProviderCategory = (typeof PARTNER_PROVIDER_CATEGORIES)[number]

/** Every category the Providers screen lists (owned or not yet ownable). */
export const PROVIDER_SCREEN_CATEGORIES = [
  "email",
  "storage",
  "payment",
  "shipping",
  "ai",
  "social_login",
] as const

/** Email accounts a partner can bring. Resend only: it is what sends today. */
export const PARTNER_EMAIL_PROVIDERS = ["resend"] as const
export type PartnerEmailProvider = (typeof PARTNER_EMAIL_PROVIDERS)[number]

export function platformOwnerPartnerId(platform: any): string | null {
  const id = platform?.metadata?.partner_id
  return typeof id === "string" && id.length ? id : null
}

/** True for a row a partner owns. JYT readers skip these. */
export function isPartnerOwnedPlatform(platform: any): boolean {
  return platformOwnerPartnerId(platform) !== null
}

/** True only when `partnerId` owns the row and its category is ownable. */
export function isOwnedBy(platform: any, partnerId: string): boolean {
  return (
    !!partnerId &&
    platformOwnerPartnerId(platform) === partnerId &&
    (PARTNER_PROVIDER_CATEGORIES as readonly string[]).includes(platform?.category)
  )
}

export function maskSecret(value: string): string {
  const v = String(value || "")
  return v.length <= 4 ? "…" : `…${v.slice(-4)}`
}

/** What a partner sees of their row. No secret, plaintext or encrypted. */
export function presentPartnerProvider(platform: any) {
  const cfg = (platform?.api_config || {}) as Record<string, any>
  return {
    id: platform.id,
    category: platform.category,
    provider: cfg.provider ?? null,
    name: platform.name,
    status: platform.status,
    from_email: cfg.from_email ?? null,
    from_name: cfg.from_name ?? null,
    api_key_hint: cfg.api_key_hint ?? null,
    api_key_present: Boolean(cfg.api_key_encrypted || cfg.api_key),
    created_at: platform.created_at ?? null,
    updated_at: platform.updated_at ?? null,
  }
}

/** One line per screen category: JYT's default, or the partner's own row. */
export function providerCategorySummary(ownRows: any[]) {
  return PROVIDER_SCREEN_CATEGORIES.map((category) => {
    const own = ownRows.find((r) => r.category === category && r.status === "active")
    return {
      category,
      mode: own ? ("own" as const) : ("default" as const),
      provider: own ? (own.api_config?.provider ?? null) : null,
      provider_id: own ? own.id : null,
      can_own: (PARTNER_PROVIDER_CATEGORIES as readonly string[]).includes(category),
    }
  })
}

export type EmailProviderInput = {
  provider: PartnerEmailProvider
  api_key?: string
  from_email?: string
  from_name?: string | null
}

/**
 * The `api_config` to store. `api_key` is encrypted here (no plaintext ever
 * reaches the row); without a new key the previous ciphertext is kept.
 */
export function buildEmailApiConfig(
  input: EmailProviderInput,
  encryption: Pick<EncryptionService, "encrypt">,
  previous?: Record<string, any> | null
): Record<string, any> {
  const prev = previous || {}
  const out: Record<string, any> = {
    provider: input.provider,
    from_email: input.from_email ?? prev.from_email ?? null,
    from_name: input.from_name === undefined ? (prev.from_name ?? null) : input.from_name,
  }
  if (input.api_key) {
    out.api_key_encrypted = encryption.encrypt(input.api_key)
    out.api_key_hint = maskSecret(input.api_key)
  } else {
    out.api_key_encrypted = prev.api_key_encrypted ?? null
    out.api_key_hint = prev.api_key_hint ?? null
  }
  // MikroORM merges JSON on update: null out any plaintext left by an old write.
  out.api_key = null
  return out
}
