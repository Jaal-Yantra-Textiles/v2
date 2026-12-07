import crypto from "crypto"

/**
 * Seal / open a secret with the platform ENCRYPTION_KEY (AES-256-GCM).
 *
 * Same algorithm, key, key-version scheme and output shape as the
 * EncryptionService module (modules/encryption/service.ts), as plain
 * functions so code that cannot resolve that module can use it too — the
 * PayU payment provider runs in an isolated module container.
 *
 * Used for partner payment secrets (#2717): a partner's own PayU salt is
 * stored sealed, and travels sealed inside payment-session data, which the
 * storefront hands to the buyer's browser.
 */

export type SealedSecret = {
  encrypted: string
  iv: string
  authTag: string
  keyVersion: number
}

const ALGORITHM = "aes-256-gcm"

const currentVersion = (): number =>
  parseInt(process.env.ENCRYPTION_KEY_VERSION || "1", 10)

const keyFor = (version: number): Buffer => {
  const raw =
    version === currentVersion()
      ? process.env.ENCRYPTION_KEY || process.env.ENCRYPTION_KEY_V1
      : process.env[`ENCRYPTION_KEY_V${version}`]
  if (!raw) {
    throw new Error(`Encryption key version ${version} is not configured`)
  }
  const key = Buffer.from(raw, "base64")
  if (key.length !== 32) {
    throw new Error(`Encryption key version ${version} must be 32 bytes`)
  }
  return key
}

export const isSealedSecret = (value: unknown): value is SealedSecret =>
  !!value &&
  typeof value === "object" &&
  typeof (value as any).encrypted === "string" &&
  typeof (value as any).iv === "string" &&
  typeof (value as any).authTag === "string"

export const sealSecret = (plaintext: string): SealedSecret => {
  if (!plaintext) throw new Error("Cannot seal an empty secret")
  const keyVersion = currentVersion()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv(ALGORITHM, keyFor(keyVersion), iv)
  let encrypted = cipher.update(plaintext, "utf8", "base64")
  encrypted += cipher.final("base64")
  return {
    encrypted,
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion,
  }
}

/** Throws if the data was tampered with or the key is wrong. */
export const openSecret = (sealed: SealedSecret): string => {
  const decipher = crypto.createDecipheriv(
    ALGORITHM,
    keyFor(sealed.keyVersion ?? 1),
    Buffer.from(sealed.iv, "base64")
  )
  decipher.setAuthTag(Buffer.from(sealed.authTag, "base64"))
  let out = decipher.update(sealed.encrypted, "base64", "utf8")
  out += decipher.final("utf8")
  return out
}
