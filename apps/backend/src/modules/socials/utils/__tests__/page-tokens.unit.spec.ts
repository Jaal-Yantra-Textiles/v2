/**
 * #2682 — page tokens cached under api_config.metadata.pages[] are stored
 * encrypted only, and readers decrypt them.
 *
 * Run:
 *   TEST_TYPE=unit npx jest --testPathPattern="page-tokens"
 */
import { decryptPageToken, encryptMetadataPageTokens, encryptPageTokens } from "../page-tokens"
import { plaintextCredentialPaths } from "../../../../api/admin/ops/maintenance-jobs/encrypt-social-page-tokens-job"

const cipher = {
  encrypt: (s: string): any => ({ enc: `v1:${Buffer.from(s).toString("base64")}` }),
  decrypt: (d: any): string => {
    if (!d || typeof d.enc !== "string" || !d.enc.startsWith("v1:")) throw new Error("undecryptable")
    return Buffer.from(d.enc.slice(3), "base64").toString("utf8")
  },
}

describe("page tokens (#2682)", () => {
  it("moves each plaintext page token to access_token_encrypted and nulls the plaintext", () => {
    const { list, changed } = encryptPageTokens(
      [{ id: "1", access_token: "TOKEN-A" }, { id: "2" }],
      cipher
    )
    expect(changed).toBe(1)
    const [a, b] = list as any[]
    expect(a.access_token).toBeNull()
    expect(cipher.decrypt(a.access_token_encrypted)).toBe("TOKEN-A")
    expect(b).toEqual({ id: "2" })
    expect(JSON.stringify(list)).not.toContain("TOKEN-A")
  })

  it("re-encrypts over a stale ciphertext (plaintext is the newer token)", () => {
    const { list } = encryptPageTokens(
      [{ id: "1", access_token: "NEW", access_token_encrypted: cipher.encrypt("OLD") }],
      cipher
    )
    expect(cipher.decrypt((list as any[])[0].access_token_encrypted)).toBe("NEW")
  })

  it("covers pages and ig_accounts and leaves other metadata alone", () => {
    const { metadata, changed } = encryptMetadataPageTokens(
      { pages: [{ id: "p", access_token: "A" }], ig_accounts: [{ id: "i", access_token: "B" }], error: "x" },
      cipher
    )
    expect(changed).toBe(2)
    expect((metadata as any).error).toBe("x")
    expect(JSON.stringify(metadata)).not.toMatch(/"access_token":"[AB]"/)
  })

  it("decryptPageToken prefers the encrypted copy, falls back to legacy plaintext", () => {
    expect(decryptPageToken({ access_token_encrypted: cipher.encrypt("ENC") }, cipher)).toBe("ENC")
    expect(decryptPageToken({ access_token: "LEGACY" }, cipher)).toBe("LEGACY")
    expect(decryptPageToken({ access_token: null }, cipher)).toBeNull()
  })

  it("the cleanup job sees nested and top-level plaintext, and nothing once encrypted", () => {
    const before = {
      access_token: "TOP",
      metadata: { pages: [{ id: "1", access_token: "PAGE" }] },
    }
    expect(plaintextCredentialPaths(before)).toEqual([
      "access_token",
      "metadata.pages[0].access_token",
    ])
    const { metadata } = encryptMetadataPageTokens(before.metadata, cipher)
    expect(plaintextCredentialPaths({ access_token: null, metadata })).toEqual([])
  })
})
