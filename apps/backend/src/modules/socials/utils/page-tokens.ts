import type { EncryptedData } from "../../encryption"

/**
 * #2682 — the Facebook/Instagram rows cache every managed page under
 * `api_config.metadata.pages[]` (and linked accounts under `ig_accounts[]`),
 * each with its own page `access_token`. Those were stored in plaintext; a page
 * token can publish, delete and message as the page.
 *
 * These helpers keep the token only as `access_token_encrypted` on each item.
 */

type Cipher = {
  encrypt: (value: string) => EncryptedData
  decrypt: (data: EncryptedData) => string
}

/** The cached-account lists under `metadata` that can carry a page token. */
export const PAGE_TOKEN_LISTS = ["pages", "ig_accounts"] as const

/**
 * Return `list` with every plaintext `access_token` moved to
 * `access_token_encrypted`. The plaintext key is set to `null`, not deleted:
 * MikroORM merges JSON columns on update, so a deleted key would survive in
 * the DB. `changed` counts items that held a plaintext token.
 */
export function encryptPageTokens(
  list: unknown,
  cipher: Cipher
): { list: unknown; changed: number } {
  if (!Array.isArray(list)) return { list, changed: 0 }
  let changed = 0
  const out = list.map((item) => {
    if (!item || typeof item !== "object") return item
    const token = (item as any).access_token
    if (typeof token !== "string" || !token) return item
    changed++
    const existing = (item as any).access_token_encrypted
    let inSync = false
    if (existing) {
      try {
        inSync = cipher.decrypt(existing as EncryptedData) === token
      } catch {
        inSync = false
      }
    }
    return {
      ...item,
      access_token: null,
      access_token_encrypted: inSync ? existing : cipher.encrypt(token),
    }
  })
  return { list: out, changed }
}

/**
 * Encrypt the page tokens in every cached list under `metadata`. Returns the
 * new metadata (same shape) and how many tokens were moved.
 */
export function encryptMetadataPageTokens(
  metadata: unknown,
  cipher: Cipher
): { metadata: unknown; changed: number } {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return { metadata, changed: 0 }
  }
  let changed = 0
  const out: Record<string, unknown> = { ...(metadata as Record<string, unknown>) }
  for (const key of PAGE_TOKEN_LISTS) {
    if (!(key in out)) continue
    const result = encryptPageTokens(out[key], cipher)
    out[key] = result.list
    changed += result.changed
  }
  return { metadata: out, changed }
}

/** A cached page's own token: the encrypted copy first, then any legacy plaintext. */
export function decryptPageToken(page: unknown, cipher: Pick<Cipher, "decrypt">): string | null {
  if (!page || typeof page !== "object") return null
  const encrypted = (page as any).access_token_encrypted
  if (encrypted) {
    try {
      return cipher.decrypt(encrypted as EncryptedData)
    } catch {
      // fall through to plaintext
    }
  }
  const plain = (page as any).access_token
  return typeof plain === "string" && plain ? plain : null
}
