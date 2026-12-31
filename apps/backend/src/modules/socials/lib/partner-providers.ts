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

/**
 * Categories a partner may own accounts for. A category is added here only
 * once the server really uses the account: a key nothing reads is never taken.
 *  - email: every email the shop sends (lib/partner-email-sender.ts).
 *  - shipping: their shop's own Delhivery parcels: price, booking, label,
 *    pickup, tracking and cancelling (lib/partner-courier-account.ts on shared
 *    JYT, partner-shipping-account.ts on a dedicated server).
 *  - ai: the partner's assistant (lib/partner-claude).
 *  - social_login: Google and Facebook sign-in in their shop
 *    (lib/social-sign-in). Two kinds side by side, each with its own default.
 */
export const SOCIAL_LOGIN_CATEGORY = "social_login"
export const PARTNER_PROVIDER_CATEGORIES = ["email", "shipping", "ai", SOCIAL_LOGIN_CATEGORY] as const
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

/** Courier accounts a partner can bring. */
export const PARTNER_SHIPPING_PROVIDERS = ["delhivery"] as const
export type PartnerShippingProvider = (typeof PARTNER_SHIPPING_PROVIDERS)[number]

/** The partner\'s own key for their assistant (lib/partner-claude). */
export const PARTNER_AI_PROVIDERS = ["anthropic"] as const

/** The partner's own Google or Facebook app for shoppers signing in. */
export const PARTNER_SOCIAL_PROVIDERS = ["google", "facebook"] as const

/**
 * What an account is an alternative to. One account per kind is in use, and
 * Google and Facebook are used side by side, so each is a kind of its own.
 */
export const kindOf = (row: any): string =>
  row?.category === SOCIAL_LOGIN_CATEGORY ? `${row.category}:${row?.api_config?.provider}` : String(row?.category)

/** How many accounts of one kind a partner may keep. */
export const MAX_ACCOUNTS_PER_CATEGORY = 5

/** Can a partner bring their own account for `category`? */
export function canOwnCategory(category: string): boolean {
  return (PARTNER_PROVIDER_CATEGORIES as readonly string[]).includes(category)
}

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

/**
 * Which of a partner's accounts is in use.
 *
 * "Default" is not a flag on every row but a time on one: making an account
 * the default writes `metadata.default_at = now` on that row alone, and the
 * latest time wins. So there is always exactly one default, two switches at
 * the same moment cannot leave two (or none), and removing the default simply
 * uncovers the one before it. Rows saved before this have no time and come
 * after any that has one, oldest first.
 */
export function orderAccounts<T extends Record<string, any>>(rows: T[] | null | undefined): T[] {
  const at = (r: any) => String(r?.metadata?.default_at ?? "")
  const made = (r: any) => (r?.created_at ? new Date(r.created_at).getTime() || 0 : 0)
  return [...(rows || [])].sort(
    (a, b) => at(b).localeCompare(at(a)) || made(a) - made(b) || String(a?.id).localeCompare(String(b?.id))
  )
}

/**
 * A courier account the partner removed while parcels booked on it may still
 * be on the road. Its key is used only to track or cancel those parcels.
 */
export function isRetiredAccount(row: any): boolean {
  return !!row?.metadata?.retired_at
}

/** A Claude key JYT staff saved for the partner, not one the partner added. */
export const isStaffClaudeRow = (row: any): boolean =>
  row?.category === "ai" && row?.api_config?.provider === "anthropic" && row?.metadata?.added_by === "staff"

/**
 * The one account of a category in use, or null (JYT's is used). For
 * social_login pass the rows of one provider: each has its own.
 */
export function pickDefaultAccount<T extends Record<string, any>>(
  rows: T[] | null | undefined,
  category: string
): T | null {
  return (
    orderAccounts(
      (rows || []).filter(
        (r) => r?.category === category && (r?.status ?? "active") === "active" && !isRetiredAccount(r)
      )
    )[0] ?? null
  )
}

export function maskSecret(value: string): string {
  const v = String(value || "")
  return v.length <= 4 ? "…" : `…${v.slice(-4)}`
}

const hasKey = (row: any) => Boolean(row?.api_config?.api_key_encrypted || row?.api_config?.api_key)

/**
 * The account cannot be relied on: no key, or its last check failed. A Google
 * or Facebook app shows no button until a check passed, so not checked counts.
 */
export function accountNeedsAttention(row: any): boolean {
  if (row?.category === SOCIAL_LOGIN_CATEGORY && row?.metadata?.last_check?.ok !== true) return true
  return !hasKey(row) || row?.metadata?.last_check?.ok === false
}

/** What a partner sees of their row. No secret, plaintext or encrypted. */
export function presentPartnerProvider(platform: any, isDefault = false) {
  const cfg = (platform?.api_config || {}) as Record<string, any>
  const check = platform?.metadata?.last_check
  return {
    id: platform.id,
    category: platform.category,
    provider: cfg.provider ?? null,
    name: platform.name,
    status: platform.status,
    is_default: isDefault,
    needs_attention: accountNeedsAttention(platform),
    last_check:
      check && typeof check.ok === "boolean"
        ? { ok: check.ok, message: String(check.message ?? ""), at: check.at ?? null }
        : null,
    from_email: cfg.from_email ?? null,
    from_name: cfg.from_name ?? null,
    // Social rows: the app's public id. Shoppers' browsers see it too.
    client_id: platform.category === SOCIAL_LOGIN_CATEGORY ? (cfg.client_id ?? null) : null,
    api_key_hint: cfg.api_key_hint ?? null,
    api_key_present: hasKey(platform),
    // Shipping rows: Delhivery's test (staging) or live host.
    mode: cfg.mode === "test" || cfg.mode === "live" ? cfg.mode : null,
    created_at: platform.created_at ?? null,
    updated_at: platform.updated_at ?? null,
  }
}

/** Every account the partner has, the ones in use first. */
export function presentPartnerProviders(ownRows: any[]) {
  const live = (ownRows || []).filter((r) => !isRetiredAccount(r))
  return PARTNER_PROVIDER_CATEGORIES.flatMap((category) => {
    const rows = orderAccounts(live.filter((r) => r.category === category))
    return rows.map((r) =>
      presentPartnerProvider(r, r.id === pickDefaultAccount(rows.filter((x) => kindOf(x) === kindOf(r)), category)?.id)
    )
  })
}

/**
 * - own: the partner's account is in use.
 * - default: JYT's account is in use.
 * - needs_attention: their account is in use and something is wrong with it.
 * - not_set_up: nothing is in use (couriers or payments on a dedicated server).
 * - not_available: a partner cannot bring an account for this yet.
 */
export type ProviderStatus = "own" | "default" | "needs_attention" | "not_set_up" | "not_available"

/** What JYT gives where the partner brought nothing. */
export type ProviderDefaults = {
  shipping?: "default" | "not_set_up"
  /** The sign-in buttons JYT's own apps give this shop. */
  social?: readonly string[]
}

/** Google and Facebook, each: whose app the shop's button uses, if any. */
export function socialLoginApps(ownRows: any[], jyt: readonly string[] = []) {
  return PARTNER_SOCIAL_PROVIDERS.map((provider) => {
    const own = pickDefaultAccount(
      (ownRows || []).filter((r) => r?.api_config?.provider === provider),
      SOCIAL_LOGIN_CATEGORY
    )
    const status: ProviderStatus = own
      ? accountNeedsAttention(own)
        ? "needs_attention"
        : "own"
      : jyt.includes(provider)
        ? "default"
        : "not_set_up"
    return { provider, status, provider_id: own?.id ?? null, jyt_default: jyt.includes(provider) }
  })
}

function socialLoginSummary(ownRows: any[], jyt: readonly string[] = []) {
  const apps = socialLoginApps(ownRows, jyt)
  const has = (s: ProviderStatus) => apps.some((a) => a.status === s)
  const own = apps.find((a) => a.status === "needs_attention") ?? apps.find((a) => a.status === "own")
  return {
    category: SOCIAL_LOGIN_CATEGORY,
    mode: own ? ("own" as const) : ("default" as const),
    status: (own?.status ?? (has("default") ? "default" : "not_set_up")) as ProviderStatus,
    provider: own?.provider ?? null,
    provider_id: own?.provider_id ?? null,
    can_own: true,
    jyt_default: jyt.length > 0,
    apps,
  }
}

/** One line per screen category: what is really in use. */
export function providerCategorySummary(ownRows: any[], defaults: ProviderDefaults = {}) {
  return PROVIDER_SCREEN_CATEGORIES.map((category) => {
    if (category === SOCIAL_LOGIN_CATEGORY) return socialLoginSummary(ownRows, defaults.social)
    const canOwn = canOwnCategory(category)
    const own = canOwn ? pickDefaultAccount(ownRows, category) : null
    const status: ProviderStatus = own
      ? accountNeedsAttention(own)
        ? "needs_attention"
        : "own"
      : category === "shipping"
        ? (defaults.shipping ?? "default")
        : "default"
    return {
      category,
      mode: own ? ("own" as const) : ("default" as const),
      status,
      provider: own ? (own.api_config?.provider ?? null) : null,
      provider_id: own ? own.id : null,
      can_own: canOwn,
      /** Without an account of their own, does JYT's answer here? */
      jyt_default: category !== "shipping" || (defaults.shipping ?? "default") === "default",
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

export type ShippingProviderInput = {
  provider: PartnerShippingProvider
  api_key?: string
  mode?: "test" | "live"
}

/**
 * The `api_config` for a partner's own courier account. The Delhivery API
 * token goes in `api_key_encrypted` (the field the courier resolver reads
 * first); without a new token the previous ciphertext is kept. `mode` picks
 * Delhivery's test (staging) or live host; live unless told otherwise.
 */
export function buildShippingApiConfig(
  input: ShippingProviderInput,
  encryption: Pick<EncryptionService, "encrypt">,
  previous?: Record<string, any> | null
): Record<string, any> {
  const prev = previous || {}
  const out: Record<string, any> = {
    provider: input.provider,
    provider_type: input.provider,
    mode: input.mode ?? (prev.mode === "test" ? "test" : "live"),
  }
  if (input.api_key) {
    out.api_key_encrypted = encryption.encrypt(input.api_key)
    out.api_key_hint = maskSecret(input.api_key)
  } else {
    out.api_key_encrypted = prev.api_key_encrypted ?? null
    out.api_key_hint = prev.api_key_hint ?? null
  }
  out.api_key = null
  return out
}

/**
 * The `api_config` for a partner's own Claude key. The model is not theirs to
 * choose here: the assistant always asks for the one it was measured with.
 */
export function buildAiApiConfig(
  input: { provider: (typeof PARTNER_AI_PROVIDERS)[number]; api_key?: string },
  encryption: Pick<EncryptionService, "encrypt">,
  previous?: Record<string, any> | null
): Record<string, any> {
  const prev = previous || {}
  return {
    provider: input.provider,
    provider_type: input.provider,
    api_key_encrypted: input.api_key ? encryption.encrypt(input.api_key) : (prev.api_key_encrypted ?? null),
    api_key_hint: input.api_key ? maskSecret(input.api_key) : (prev.api_key_hint ?? null),
    api_key: null,
  }
}

/** The `api_config` for a partner's own Google or Facebook app: a public id and an encrypted secret. */
export function buildSocialApiConfig(
  input: { provider: (typeof PARTNER_SOCIAL_PROVIDERS)[number]; client_id?: string; api_key?: string },
  encryption: Pick<EncryptionService, "encrypt">,
  previous?: Record<string, any> | null
): Record<string, any> {
  const prev = previous || {}
  return {
    provider: input.provider,
    client_id: input.client_id ?? prev.client_id ?? null,
    api_key_encrypted: input.api_key ? encryption.encrypt(input.api_key) : (prev.api_key_encrypted ?? null),
    api_key_hint: input.api_key ? maskSecret(input.api_key) : (prev.api_key_hint ?? null),
    api_key: null,
  }
}
