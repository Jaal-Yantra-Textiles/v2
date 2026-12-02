/**
 * Unit test — social-platforms secret handling (#32A API hardening)
 *
 * The admin social-platforms API used to echo back raw credentials in
 * `api_config`. These cover the three guarantees in secrets.ts:
 *   - redact: no plaintext OR ciphertext leaves the API by default
 *   - reveal: a raw secret only comes back for an MFA-enabled caller that asks
 *   - preserve: a blank-field save restores omitted secrets server-side
 *
 * Run:
 *   TEST_TYPE=unit npx jest --testPathPattern="social-platforms/__tests__/secrets"
 */
import { Modules } from "@medusajs/framework/utils"
import {
  redactApiConfig,
  preserveExistingSecrets,
  isSecretRevealAllowed,
} from "../secrets"

describe("redactApiConfig (#32A)", () => {
  const fullConfig = {
    provider: "whatsapp",
    phone_number_id: "123",
    waba_id: "456",
    access_token: "PLAINTEXT-TOKEN",
    access_token_encrypted: { enc: "v1:abc" },
    app_secret: "PLAINTEXT-SECRET",
    webhook_verify_token: "VERIFY",
    templates: [{ name: "t1" }],
  }

  it("strips plaintext AND ciphertext, keeps non-secret config, adds presence flags", () => {
    const out = redactApiConfig(fullConfig)!
    // Secrets gone (both shapes)…
    expect(out.access_token).toBeUndefined()
    expect(out.access_token_encrypted).toBeUndefined()
    expect(out.app_secret).toBeUndefined()
    expect(out.webhook_verify_token).toBeUndefined()
    // …presence preserved for the UI…
    expect(out.access_token_present).toBe(true)
    expect(out.app_secret_present).toBe(true)
    // …non-secret config untouched.
    expect(out.phone_number_id).toBe("123")
    expect(out.waba_id).toBe("456")
    expect(out.templates).toEqual([{ name: "t1" }])
  })

  it("does not mutate the input", () => {
    const copy = JSON.parse(JSON.stringify(fullConfig))
    redactApiConfig(fullConfig)
    expect(fullConfig).toEqual(copy)
  })

  it("reveals the decrypted token (and only then) when reveal=true", () => {
    const fakeEncryption: any = {
      decrypt: (d: any) => (d?.enc === "v1:abc" ? "PLAINTEXT-TOKEN" : null),
    }
    const out = redactApiConfig(fullConfig, { reveal: true, encryptionService: fakeEncryption })!
    expect(out.access_token).toBe("PLAINTEXT-TOKEN")
    // Ciphertext blob is dropped from a revealed response.
    expect(out.access_token_encrypted).toBeUndefined()
  })

  it("passes through null/empty config unchanged", () => {
    expect(redactApiConfig(null)).toBeNull()
    expect(redactApiConfig(undefined)).toBeUndefined()
  })

  // Carrier rows arrived after this list was written. Blue Dart's licence key
  // is the credential that books a BILLABLE waybill, and it sits beside a
  // `client_secret` that was already covered — so the row would have looked
  // protected while echoing the expensive half in plaintext.
  it("redacts carrier shipping-account credentials", () => {
    const out = redactApiConfig({
      provider: "bluedart",
      login_id: "LOGIN",
      licence_key: "LICENCE",
      client_secret: "GATEWAY",
      customer_code: "000001",
    })!

    expect(out.licence_key).toBeUndefined()
    expect(out.login_id).toBeUndefined()
    expect(out.client_secret).toBeUndefined()
    expect(out.licence_key_present).toBe(true)
    expect(out.login_id_present).toBe(true)
    // Non-secret carrier config still comes back — the UI needs it to show
    // which account is configured.
    expect(out.provider).toBe("bluedart")
    expect(out.customer_code).toBe("000001")
  })
})

describe("preserveExistingSecrets (#32A)", () => {
  it("restores omitted/blank secrets from the existing row", () => {
    const existing = {
      provider: "whatsapp",
      access_token_encrypted: { enc: "v1:keep" },
      app_secret: "KEEP-SECRET",
    }
    const incoming = {
      provider: "whatsapp",
      phone_number_id: "999",
      // secrets omitted (redacted response → blank-field save)
    }
    const merged = preserveExistingSecrets(incoming, existing)!
    expect(merged.phone_number_id).toBe("999")
    expect(merged.access_token_encrypted).toEqual({ enc: "v1:keep" })
    expect(merged.app_secret).toBe("KEEP-SECRET")
  })

  it("lets a freshly-submitted secret win over the existing one", () => {
    const existing = { access_token: "OLD" }
    const incoming = { access_token: "NEW" }
    const merged = preserveExistingSecrets(incoming, existing)!
    expect(merged.access_token).toBe("NEW")
  })

  it("strips UI-only *_present hints before persisting", () => {
    const merged = preserveExistingSecrets(
      { access_token_present: true, phone_number_id: "1" },
      {}
    )!
    expect(merged.access_token_present).toBeUndefined()
    expect(merged.phone_number_id).toBe("1")
  })
})

describe("isSecretRevealAllowed (#32A MFA gate)", () => {
  function makeReq(opts: {
    revealQuery?: string
    authIdentityId?: string
    factors?: any[]
    throws?: boolean
  }): any {
    return {
      query: { reveal_secrets: opts.revealQuery },
      auth_context: opts.authIdentityId ? { auth_identity_id: opts.authIdentityId } : undefined,
      scope: {
        resolve: (key: string) => {
          if (key === Modules.AUTH) {
            return {
              listAuthMfa: async () => {
                if (opts.throws) throw new Error("boom")
                return opts.factors ?? []
              },
            }
          }
          throw new Error(`unexpected resolve(${key})`)
        },
      },
    }
  }

  it("false when reveal not requested", async () => {
    expect(
      await isSecretRevealAllowed(makeReq({ authIdentityId: "ai_1", factors: [{ status: "enabled" }] }))
    ).toBe(false)
  })

  it("false when requested but identity has no enabled MFA factor", async () => {
    expect(
      await isSecretRevealAllowed(makeReq({ revealQuery: "true", authIdentityId: "ai_1", factors: [] }))
    ).toBe(false)
  })

  it("true when reveal requested and identity has an enabled MFA factor", async () => {
    expect(
      await isSecretRevealAllowed(
        makeReq({ revealQuery: "true", authIdentityId: "ai_1", factors: [{ status: "enabled" }] })
      )
    ).toBe(true)
  })

  it("fails closed (false) on any error or missing auth context", async () => {
    expect(await isSecretRevealAllowed(makeReq({ revealQuery: "true" }))).toBe(false)
    expect(
      await isSecretRevealAllowed(makeReq({ revealQuery: "true", authIdentityId: "ai_1", throws: true }))
    ).toBe(false)
  })
})

describe("nested secrets — cached Facebook pages (2026-12-02)", () => {
  const fbConfig = {
    provider: "facebook",
    page_id: "747",
    access_token: "USER-TOKEN",
    metadata: {
      pages: [
        { id: "747", name: "Cici Label", access_token: "PAGE-TOKEN-747" },
        { id: "900", name: "Other", access_token: "PAGE-TOKEN-900" },
      ],
      ig_accounts: [{ id: "178", page_id: "747", username: "cici_label" }],
    },
  }

  it("strips page access tokens at any depth and leaves a presence hint", () => {
    const out = redactApiConfig(fbConfig) as any
    expect(JSON.stringify(out)).not.toContain("PAGE-TOKEN")
    expect(out.metadata.pages[0]).toEqual({ id: "747", name: "Cici Label", access_token_present: true })
    expect(out.metadata.ig_accounts[0].username).toBe("cici_label")
  })

  it("a save of the redacted config puts each page's own token back", () => {
    const redacted = redactApiConfig(fbConfig) as any
    // the form sends the pages back reordered
    redacted.metadata.pages.reverse()
    const saved = preserveExistingSecrets(redacted, fbConfig) as any
    expect(saved.metadata.pages.find((p: any) => p.id === "747").access_token).toBe("PAGE-TOKEN-747")
    expect(saved.metadata.pages.find((p: any) => p.id === "900").access_token).toBe("PAGE-TOKEN-900")
    expect(JSON.stringify(saved)).not.toContain("_present")
    expect(saved.access_token).toBe("USER-TOKEN")
  })

  it("pages sent back with no token get their own stored one (matched by id)", () => {
    const incoming = { metadata: { pages: [{ id: "900", name: "Other" }, { id: "747", name: "Cici Label", access_token_present: true }] } }
    const saved = preserveExistingSecrets(incoming, fbConfig) as any
    expect(saved.metadata.pages[0]).toEqual({ id: "900", name: "Other", access_token: "PAGE-TOKEN-900" })
    expect(saved.metadata.pages[1]).toEqual({ id: "747", name: "Cici Label", access_token: "PAGE-TOKEN-747" })
  })

  it("a new token typed into a nested field wins over the stored one", () => {
    const incoming = { metadata: { pages: [{ id: "747", access_token: "NEW" }] } }
    const saved = preserveExistingSecrets(incoming, fbConfig) as any
    expect(saved.metadata.pages[0].access_token).toBe("NEW")
  })
})
