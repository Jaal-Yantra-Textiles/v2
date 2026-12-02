import {
  isSealedSecret,
  openSecret,
  sealSecret,
  type SealedSecret,
} from "../../../lib/secrets/secret-box"

/**
 * How a partner's PayU credentials are stored in
 * partner_payment_config.credentials (#2717).
 *
 * - merchant_key is not a secret (PayU's checkout form carries it to the
 *   browser anyway), so it stays readable.
 * - merchant_salt IS the secret (it signs PayU hashes): stored SEALED as
 *   `merchant_salt_sealed`, never as plaintext.
 *
 * Rows written before this change hold a plaintext `merchant_salt`; readers
 * accept both shapes until the backfill job ("seal-partner-payment-secrets")
 * has sealed them.
 */
export type StoredPayuCredentials = {
  merchant_key?: string
  mode?: "test" | "live"
  merchant_salt_sealed?: SealedSecret
  /** legacy plaintext — only on rows from before sealing */
  merchant_salt?: string
  /** legacy, never read by checkout — Stripe goes through Connect */
  api_key?: string
  api_key_sealed?: SealedSecret
}

export type PayuCredentialsInput = {
  merchant_key?: string
  merchant_salt?: string
  mode?: "test" | "live"
}

/**
 * Merge a partner's input onto what is stored and seal the salt. A field the
 * partner left out keeps its stored value, so changing only `mode` does not
 * wipe the salt.
 */
export const sealPayuCredentials = (
  input: PayuCredentialsInput,
  existing?: StoredPayuCredentials | null
): StoredPayuCredentials => {
  const out: StoredPayuCredentials = {}
  const key = input.merchant_key ?? existing?.merchant_key
  const mode = input.mode ?? existing?.mode
  if (key) out.merchant_key = key
  if (mode) out.mode = mode

  if (input.merchant_salt) {
    out.merchant_salt_sealed = sealSecret(input.merchant_salt)
  } else if (existing?.merchant_salt_sealed) {
    out.merchant_salt_sealed = existing.merchant_salt_sealed
  } else if (existing?.merchant_salt) {
    out.merchant_salt_sealed = sealSecret(existing.merchant_salt)
  }
  return out
}

/** Plain salt for server-side use only. Null when none is stored. */
export const readPayuSalt = (
  stored?: StoredPayuCredentials | null
): string | null => {
  if (!stored) return null
  if (isSealedSecret(stored.merchant_salt_sealed)) {
    return openSecret(stored.merchant_salt_sealed)
  }
  return stored.merchant_salt || null
}

/** True when a row still holds a plaintext secret the backfill must seal. */
export const hasPlaintextSecret = (stored?: StoredPayuCredentials | null) =>
  !!stored && (typeof stored.merchant_salt === "string" || typeof stored.api_key === "string")

/** Seal every plaintext secret in a stored row (backfill). */
export const sealStoredCredentials = (
  stored: StoredPayuCredentials
): StoredPayuCredentials => {
  const { merchant_salt, api_key, ...rest } = stored
  const out: StoredPayuCredentials = { ...rest }
  if (merchant_salt) out.merchant_salt_sealed = sealSecret(merchant_salt)
  if (api_key) out.api_key_sealed = sealSecret(api_key)
  return out
}

const maskString = (v: string) =>
  v.length > 6 ? `${v.slice(0, 4)}****${v.slice(-2)}` : "****"

/**
 * What a response may show. Flat strings, so the partner portal's
 * "key: value" cell keeps working. A secret is only ever "••••••".
 */
export const maskStoredCredentials = (
  stored?: Record<string, any> | null
): Record<string, string> | null => {
  if (!stored) return null
  const out: Record<string, string> = {}
  if (stored.merchant_key) out.merchant_key = maskString(String(stored.merchant_key))
  if (stored.merchant_salt || stored.merchant_salt_sealed) out.merchant_salt = "••••••"
  if (stored.api_key || stored.api_key_sealed) out.api_key = "••••••"
  if (stored.mode) out.mode = String(stored.mode)
  return out
}

/** A config row as any API response may show it: secrets never leave. */
export const presentPaymentConfig = <T extends { credentials?: any }>(config: T): T =>
  config
    ? ({ ...config, credentials: maskStoredCredentials(config.credentials) } as T)
    : config
