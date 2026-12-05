import {
  hasPlaintextSecret,
  maskStoredCredentials,
  readPayuSalt,
  sealPayuCredentials,
  sealStoredCredentials,
} from "../lib/credentials"

process.env.ENCRYPTION_KEY =
  process.env.ENCRYPTION_KEY || Buffer.alloc(32, 3).toString("base64")

describe("partner PayU credentials at rest (#2717)", () => {
  it("seals the salt on write and opens it for the server", () => {
    const stored = sealPayuCredentials({ merchant_key: "K", merchant_salt: "S3cret", mode: "test" })
    expect(stored.merchant_salt).toBeUndefined()
    expect(JSON.stringify(stored)).not.toContain("S3cret")
    expect(readPayuSalt(stored)).toBe("S3cret")
    expect(stored.merchant_key).toBe("K")
  })

  it("an update without a salt keeps the stored one", () => {
    const first = sealPayuCredentials({ merchant_key: "K", merchant_salt: "keep", mode: "test" })
    const next = sealPayuCredentials({ mode: "live" }, first)
    expect(next.mode).toBe("live")
    expect(next.merchant_key).toBe("K")
    expect(readPayuSalt(next)).toBe("keep")
  })

  it("an update without a salt seals a legacy plaintext one", () => {
    const next = sealPayuCredentials({ mode: "live" }, { merchant_key: "K", merchant_salt: "old" })
    expect(next.merchant_salt).toBeUndefined()
    expect(readPayuSalt(next)).toBe("old")
  })

  it("reads a legacy plaintext row until the backfill seals it", () => {
    const legacy = { merchant_key: "K", merchant_salt: "plain" }
    expect(readPayuSalt(legacy)).toBe("plain")
    expect(hasPlaintextSecret(legacy)).toBe(true)
    const sealed = sealStoredCredentials({ ...legacy, api_key: "sk_live_x" })
    expect(hasPlaintextSecret(sealed)).toBe(false)
    expect(JSON.stringify(sealed)).not.toMatch(/plain|sk_live_x/)
    expect(readPayuSalt(sealed)).toBe("plain")
  })

  it("masks: never a secret, never the sealed blob", () => {
    const stored = sealPayuCredentials({ merchant_key: "abcdefgh12", merchant_salt: "S3cret", mode: "live" })
    const masked = maskStoredCredentials(stored)!
    expect(masked).toEqual({ merchant_key: "abcd****12", merchant_salt: "••••••", mode: "live" })
    expect(JSON.stringify(masked)).not.toMatch(/S3cret|encrypted|authTag/)
  })
})
